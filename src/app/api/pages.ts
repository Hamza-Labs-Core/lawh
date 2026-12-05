import type { AppEnv } from '../../shared/env';
import { ApiError, conflict, invalid, notFound } from '../../shared/errors';
import { matchesEtag } from '../../shared/etag';
import { newId } from '../../shared/ids';
import { encodeCursor, listPageRows, pageLimit, readCursor, tagsOf } from '../pages/list';
import { PURGE_AFTER } from '../housekeeping';
import { type Project, projectBySlug, projectJson, usableProjects } from './auth';
import { detailStatements, indexStatements, unindexStatements } from '../search';
import { entryTextOf } from '../search/entry';
import { dispatchOutbox } from '../webhooks/deliver';
import { notifyLive } from './live';
import { onlyKeys, oneOf, readJson, text } from './body';
import { idempotent, mustChange, replay, writeOnce } from './idempotency';
import type { Context } from './router';

export interface PageRow {
  id: string; project_id: string; slug: string; title: string; summary: string; lang: string; status: string;
  current_version: number; created_at: number; updated_at: number; deleted_at: number | null;
}

export interface Meta { title?: string; summary?: string; lang?: 'en' | 'ar'; tags?: string[]; status?: 'draft' | 'in_review' | 'archived' }

export function readMeta(body: Record<string, unknown>): Meta {
  onlyKeys(body, ['title', 'summary', 'lang', 'tags', 'status']);
  const meta: Meta = {};
  if (body.title !== undefined) meta.title = text(body.title, 'title', { min: 1, max: 200 });
  if (body.summary !== undefined) meta.summary = text(body.summary, 'summary', { max: 1000 });
  if (body.lang !== undefined) meta.lang = oneOf(body.lang, 'lang', ['en', 'ar'] as const);
  if (body.status !== undefined) meta.status = oneOf(body.status, 'status', ['draft', 'in_review', 'archived'] as const);
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags) || body.tags.length > 20) throw invalid('tags must be a list of at most 20.');
    meta.tags = [...new Set(body.tags.map((tag) => text(tag, 'A tag', { min: 1, max: 40 }).trim().normalize('NFC')))];
  }
  return meta;
}

export const pageUrl = (ctx: Context, project: Project, slug: string): string => `${ctx.url.origin}/p/${project.slug}/${slug}`;

export const pageJson = (ctx: Context, project: Project, page: PageRow, tags: string[]) => ({
  id: page.id, project: project.slug, slug: page.slug, url: pageUrl(ctx, project, page.slug), title: page.title, summary: page.summary,
  lang: page.lang, tags, status: page.status, currentVersion: page.current_version, createdAt: page.created_at, updatedAt: page.updated_at,
});

/** A page by its address. A deleted page is not found. */
export async function findPage(env: AppEnv, project: Project, slug: string): Promise<PageRow> {
  const page = await env.DB.prepare('SELECT * FROM pages WHERE project_id = ? AND slug = ?').bind(project.id, slug).first<PageRow>();
  if (!page || page.deleted_at !== null) throw notFound();
  return page;
}

export async function filesOf(env: AppEnv, pageId: string, n: number) {
  const { results } = await env.DB.prepare(
    'SELECT f.path, f.sha256, f.bytes FROM page_versions v JOIN version_files f ON f.version_id = v.id WHERE v.page_id = ? AND v.n = ? ORDER BY f.path')
    .bind(pageId, n).all<{ path: string; sha256: string; bytes: number }>();
  return results;
}

export function tagStatements(env: AppEnv, pageId: string, projectId: string, tags: string[], at: number): D1PreparedStatement[] {
  return [
    env.DB.prepare('DELETE FROM page_tags WHERE page_id = ?').bind(pageId),
    env.DB.prepare('INSERT INTO page_tags(page_id, tag, project_id, sort_at) SELECT ?, value, ?, ? FROM json_each(?)').bind(pageId, projectId, at, JSON.stringify(tags)),
  ];
}

export function eventStatement(env: AppEnv, projectId: string, pageId: string, type: string, subjectId: string, agentId: string, at: number): D1PreparedStatement {
  return env.DB.prepare("INSERT INTO events(project_id, page_id, type, subject_id, created_at, actor_type, actor_id) VALUES(?,?,?,?,?,'agent',?)")
    .bind(projectId, pageId, type, subjectId, at, agentId);
}

export async function listProjects(ctx: Context): Promise<Response> {
  const projects = await usableProjects(ctx.env, ctx.caller);
  return Response.json({ items: projects.map(projectJson) });
}

export async function me(ctx: Context): Promise<Response> {
  const { caller } = ctx;
  return Response.json({
    agentId: caller.agentId, name: caller.agentName, scopes: [...caller.scopes], allProjects: caller.allProjects,
    projects: (await usableProjects(ctx.env, caller)).map(projectJson), expiresAt: caller.expiresAt,
  });
}

export async function listPages(ctx: Context): Promise<Response> {
  const { env, url, caller } = ctx;
  const slug = url.searchParams.get('project');
  const projects = slug !== null ? [await projectBySlug(env, caller, slug)] : caller.allProjects ? null : await usableProjects(env, caller);
  const { items, next } = await listPageRows(env, url, projects);
  return Response.json({ items: items.map(({ page, project, tags }) => pageJson(ctx, project, page, tags)), next });
}

export async function getPage(ctx: Context): Promise<Response> {
  const project = await projectBySlug(ctx.env, ctx.caller, ctx.params[0]!);
  const page = await findPage(ctx.env, project, ctx.params[1]!);
  const etag = `"${page.current_version}-${page.updated_at}"`;
  if (matchesEtag(ctx.request.headers.get('If-None-Match'), etag)) return new Response(null, { status: 304, headers: { ETag: etag } });
  const [tags, files] = await Promise.all([tagsOf(ctx.env, [page.id]), filesOf(ctx.env, page.id, page.current_version)]);
  return Response.json({ ...pageJson(ctx, project, page, tags.get(page.id) ?? []), files }, { headers: { ETag: etag } });
}

/** Abort the whole D1 batch if this key lost write access during request processing. */
export function writeAccess(ctx: Context, projectId: string): D1PreparedStatement {
  return ctx.env.DB.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM agent_keys k JOIN agents a ON a.id = k.agent_id JOIN members m ON m.id = a.member_id
    WHERE k.id = ?1 AND k.revoked_at IS NULL AND a.disabled_at IS NULL AND m.removed_at IS NULL
      AND k.expires_at > MAX(?3, unixepoch('subsec') * 1000)
      AND EXISTS (SELECT 1 FROM settings WHERE key = 'instance' AND value_json = 'true')
      AND ((m.role = 'owner' AND k.all_projects = 1) OR EXISTS (
        SELECT 1 FROM agent_key_projects kp WHERE kp.key_id = k.id AND kp.project_id = ?2))
      AND (m.role = 'owner' OR (
        EXISTS (SELECT 1 FROM settings WHERE key = 'teams' AND value_json = 'true')
        AND EXISTS (SELECT 1 FROM project_access x WHERE x.member_id = m.id AND x.project_id = ?2 AND x.level = 4)))
  ) THEN 1 ELSE json_extract('{}', 'denied_write_access') END`).bind(ctx.caller.keyId, projectId, Date.now());
}

export function checkWriteError(error: unknown): never {
  if (String(error).includes('denied_write_access')) throw new ApiError('forbidden', 'Write access has changed.');
  throw error;
}

export async function updatePage(ctx: Context): Promise<Response> {
  const { env, caller } = ctx;
  const project = await projectBySlug(env, caller, ctx.params[0]!);
  const { body, text: raw } = await readJson(ctx.request);
  const idem = await idempotent(ctx.request, raw);
  const earlier = await replay(env, caller, idem);
  if (earlier) return Response.json(earlier.json, { status: earlier.status });
  const meta = readMeta(body);
  if (Object.keys(meta).length === 0) throw invalid('Nothing to change.');
  const page = await findPage(env, project, ctx.params[1]!);
  const tags = meta.tags ?? (await tagsOf(env, [page.id])).get(page.id) ?? [];
  const now = Math.max(Date.now(), page.updated_at + 1);
  const changed: PageRow = {
    ...page, title: meta.title ?? page.title, summary: meta.summary ?? page.summary, lang: meta.lang ?? page.lang,
    status: meta.status ?? page.status, updated_at: now,
  };
  const indexed = await env.DB.prepare('SELECT 1 FROM pages_fts_map WHERE page_id = ?').bind(page.id).first();
  const bodyText = indexed ? null : await entryTextOf(env, page.id, page.current_version);
  const metaForIndex = { title: changed.title, summary: changed.summary, tags };
  const statements = [
    writeAccess(ctx, project.id),
    // Nothing matches when someone else changed or deleted the page meanwhile; the next statement then fails the batch.
    env.DB.prepare('UPDATE pages SET title=?, summary=?, lang=?, status=?, updated_at=? WHERE id=? AND updated_at=? AND deleted_at IS NULL')
      .bind(changed.title, changed.summary, changed.lang, changed.status, now, page.id, page.updated_at),
    mustChange(env),
    ...(meta.tags ? tagStatements(env, page.id, project.id, tags, now) : []),
    ...(changed.status !== page.status ? [eventStatement(env, project.id, page.id, 'page.status', page.id, caller.agentId, now)] : []),
    ...(bodyText === null ? detailStatements(env, page.id, metaForIndex) : indexStatements(env, page.id, metaForIndex, bodyText)),
  ];
  try {
    const stored = await writeOnce(env, caller, idem, { status: 200, json: pageJson(ctx, project, changed, [...tags].sort()) }, statements);
    if (changed.status !== page.status) {
      ctx.ctx.waitUntil(dispatchOutbox(env).catch(() => undefined));
      ctx.ctx.waitUntil(notifyLive(env, project.id).catch(() => undefined));
    }
    return Response.json(stored.json, { status: stored.status });
  } catch (error) {
    if (String(error).includes('malformed JSON')) throw conflict('The page changed meanwhile. Read it again.');
    checkWriteError(error);
  }
}

/** Soft-deletes a page on behalf of an agent with `pages:write`. Recoverable for 30 days in Settings -> Deleted pages or via restore. */
export async function deletePage(ctx: Context): Promise<Response> {
  const { env, caller } = ctx;
  const project = await projectBySlug(env, caller, ctx.params[0]!);
  const page = await findPage(env, project, ctx.params[1]!);
  const now = Date.now();
  await env.DB.batch([
    writeAccess(ctx, project.id),
    env.DB.prepare('UPDATE pages SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').bind(now, page.id),
    env.DB.prepare("INSERT INTO audit(at, actor_type, actor_id, action, subject_id) SELECT ?, 'agent', ?, 'page.delete', ? WHERE changes() = 1").bind(now, caller.agentId, page.id),
    ...unindexStatements(env, page.id),
  ]).catch(checkWriteError);
  ctx.ctx.waitUntil(notifyLive(env, page.project_id).catch(() => undefined));
  return new Response(null, { status: 204 });
}

/** Restores (undoes soft-delete of) a page within the 30-day retention window on behalf of an agent with `pages:write`. */
export async function restorePage(ctx: Context): Promise<Response> {
  const { env, caller } = ctx;
  const project = await projectBySlug(env, caller, ctx.params[0]!);
  const page = await env.DB.prepare('SELECT * FROM pages WHERE project_id = ? AND slug = ?').bind(project.id, ctx.params[1]!).first<PageRow>();
  if (!page || page.deleted_at === null) throw notFound();
  const now = Date.now();
  if (page.deleted_at < now - PURGE_AFTER + 60_000) throw notFound();
  const updatedAt = Math.max(now, page.updated_at + 1);
  const tags = (await tagsOf(env, [page.id])).get(page.id) ?? [];
  const bodyText = await entryTextOf(env, page.id, page.current_version);
  try {
    await env.DB.batch([
      writeAccess(ctx, project.id),
      env.DB.prepare("SELECT CASE WHEN EXISTS (SELECT 1 FROM page_versions WHERE page_id = ? AND n = ?) THEN 1 ELSE json('purged') END").bind(page.id, page.current_version),
      env.DB.prepare('UPDATE pages SET deleted_at = NULL, updated_at = MAX(updated_at + 1, ?) WHERE id = ? AND deleted_at = ?').bind(updatedAt, page.id, page.deleted_at),
      env.DB.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('restored') END"),
      ...indexStatements(env, page.id, { title: page.title, summary: page.summary, tags }, bodyText),
      env.DB.prepare("INSERT INTO audit(at, actor_type, actor_id, action, subject_id) VALUES(?, 'agent', ?, 'page.restore', ?)").bind(now, caller.agentId, page.id),
    ]);
  } catch (error) {
    if (String(error).includes('malformed JSON')) {
      const exists = await env.DB.prepare('SELECT 1 FROM pages p JOIN page_versions v ON v.page_id = p.id AND v.n = p.current_version WHERE p.id = ?').bind(page.id).first();
      if (!exists) throw notFound();
      throw conflict('It was restored meanwhile.');
    }
    checkWriteError(error);
  }
  ctx.ctx.waitUntil(notifyLive(env, page.project_id).catch(() => undefined));
  return Response.json(pageJson(ctx, project, { ...page, deleted_at: null, updated_at: updatedAt }, tags));
}

export interface VersionRow { id: string; n: number; note: string; bytes: number; file_count: number; agent: string; created_at: number }
export const versionJson = (v: VersionRow) => ({ n: v.n, note: v.note, bytes: v.bytes, fileCount: v.file_count, publishedBy: v.agent, createdAt: v.created_at });
export const VERSION = 'SELECT v.id, v.n, v.note, v.bytes, v.file_count, a.name agent, v.created_at FROM page_versions v JOIN agents a ON a.id = v.published_by';

export async function versionList(env: AppEnv, url: URL, page: PageRow): Promise<{ items: ReturnType<typeof versionJson>[]; next: string | null }> {
  const limit = pageLimit(url), before = readCursor(url, ['number'])?.[0] ?? Number.MAX_SAFE_INTEGER;
  const { results } = await env.DB.prepare(`${VERSION} WHERE v.page_id = ? AND v.n < ? ORDER BY v.n DESC LIMIT ?`).bind(page.id, before, limit + 1).all<VersionRow>();
  const items = results.slice(0, limit);
  return { items: items.map(versionJson), next: results.length > limit ? encodeCursor([items.at(-1)!.n]) : null };
}

export async function listVersions(ctx: Context): Promise<Response> {
  const project = await projectBySlug(ctx.env, ctx.caller, ctx.params[0]!);
  return Response.json(await versionList(ctx.env, ctx.url, await findPage(ctx.env, project, ctx.params[1]!)));
}

async function findVersion(ctx: Context): Promise<{ page: PageRow; version: VersionRow }> {
  const project = await projectBySlug(ctx.env, ctx.caller, ctx.params[0]!);
  const page = await findPage(ctx.env, project, ctx.params[1]!);
  const version = await ctx.env.DB.prepare(`${VERSION} WHERE v.page_id = ? AND v.n = ?`).bind(page.id, Number(ctx.params[2])).first<VersionRow>();
  if (!version) throw notFound();
  return { page, version };
}

export async function getVersion(ctx: Context): Promise<Response> {
  const { page, version } = await findVersion(ctx);
  return Response.json({ ...versionJson(version), files: await filesOf(ctx.env, page.id, version.n) });
}

/** Always an attachment with a closed sandbox: a page's file never runs on the app host. */
export async function readFile(ctx: Context): Promise<Response> {
  const { version } = await findVersion(ctx);
  const path = ctx.url.searchParams.get('path') ?? '';
  const file = await ctx.env.DB.prepare('SELECT b.r2_key FROM version_files f JOIN blobs b ON b.sha256 = f.sha256 WHERE f.version_id = ? AND f.path = ?')
    .bind(version.id, path).first<{ r2_key: string }>();
  if (!file) throw notFound();
  const object = await ctx.env.FILES.get(file.r2_key);
  if (!object) throw new Error('R2 object missing');
  return new Response(object.body, {
    headers: {
      'Content-Type': 'application/octet-stream', 'Content-Length': String(object.size),
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.split('/').at(-1)!).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
    },
  });
}

export const newPageId = (now: number): string => newId('pag', now);
