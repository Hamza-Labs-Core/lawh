import type { AppEnv } from '../../shared/env';
import { ApiError, conflict, notFound } from '../../shared/errors';
import { oneOf, onlyKeys, readJson } from '../api/body';
import { findPage, type PageRow } from '../api/pages';
import { PURGE_AFTER } from '../housekeeping';
import { STATUSES, encodeCursor, pageLimit, readCursor, tagsOf } from '../pages/list';
import { indexStatements, statusStatements, unindexStatements } from '../search';
import { entryTextOf } from '../search/entry';
import { dispatchOutbox } from '../webhooks/deliver';
import { notifyLive } from '../api/live';
import { levelOn, openProject, visibleProjects } from './access';
import type { SignedIn } from './router';
import { auditStatement } from './session';

/** What managers do with a page: its status, deleting it, and bringing it back. */

const MANAGER = 4;
const refuse = () => new ApiError('forbidden', 'Your level does not allow this.');

/** Fails the batch unless the caller is still active and manages this project at write time. */
const stillManager = (env: AppEnv, memberId: string, projectId: string): D1PreparedStatement =>
  env.DB.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM members m WHERE m.id = ?1 AND m.removed_at IS NULL AND (
      m.role = 'owner' OR EXISTS (SELECT 1 FROM project_access x WHERE x.member_id = m.id AND x.project_id = ?2 AND x.level = 4)
    )
  ) THEN 1 ELSE json('forbidden') END`).bind(memberId, projectId);

async function managed(ctx: SignedIn): Promise<PageRow> {
  const { project, level } = await openProject(ctx.env, ctx.person, ctx.params[0]!, 1), page = await findPage(ctx.env, project, ctx.params[1]!);
  if (level < MANAGER) throw refuse();
  return page;
}

export async function setStatus(ctx: SignedIn): Promise<Response> {
  const { env, person } = ctx, page = await managed(ctx), { body } = await readJson(ctx.request);
  onlyKeys(body, ['status']);
  const status = oneOf(body.status, 'status', STATUSES), now = Date.now();
  try {
    await env.DB.batch([
      stillManager(env, person.memberId, page.project_id),
      env.DB.prepare("SELECT CASE WHEN EXISTS (SELECT 1 FROM pages WHERE id = ? AND deleted_at IS NULL) THEN 1 ELSE json('gone') END").bind(page.id),
      env.DB.prepare('UPDATE pages SET status = ?1, updated_at = MAX(updated_at + 1, ?2) WHERE id = ?3 AND status <> ?1 AND deleted_at IS NULL').bind(status, now, page.id),
      env.DB.prepare("INSERT INTO events(project_id, page_id, type, subject_id, created_at, actor_type, actor_id) SELECT ?, ?, 'page.status', ?, ?, 'person', ? WHERE changes() = 1")
        .bind(page.project_id, page.id, page.id, now, person.memberId),
      ...statusStatements(env, page.id),
    ]);
  } catch (error) {
    if (String(error).includes('malformed JSON')) {
      const level = await levelOn(env, person, page.project_id);
      if (level < 1) throw notFound();
      if (level < MANAGER) throw refuse();
      throw notFound();
    }
    throw error;
  }
  ctx.ctx.waitUntil(dispatchOutbox(env).catch(() => undefined));
  ctx.ctx.waitUntil(notifyLive(env, page.project_id).catch(() => undefined));
  return Response.json({ status });
}

/** Out of every list and the search at once; gone for good after 30 days. */
export async function deletePage(ctx: SignedIn): Promise<Response> {
  const { env, person } = ctx, page = await managed(ctx), now = Date.now();
  try {
    await env.DB.batch([
      stillManager(env, person.memberId, page.project_id),
      env.DB.prepare('UPDATE pages SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').bind(now, page.id),
      env.DB.prepare("INSERT INTO audit(at, actor_type, actor_id, action, subject_id) SELECT ?, 'member', ?, 'page.delete', ? WHERE changes() = 1").bind(now, person.memberId, page.id),
      ...unindexStatements(env, page.id),
    ]);
  } catch (error) {
    if (String(error).includes('malformed JSON')) {
      const level = await levelOn(env, person, page.project_id);
      throw level < 1 ? notFound() : refuse();
    }
    throw error;
  }
  ctx.ctx.waitUntil(notifyLive(env, page.project_id).catch(() => undefined));
  return new Response(null, { status: 204 });
}

/** Pages that can still be brought back, newest deletion first. */
export async function listDeleted(ctx: SignedIn): Promise<Response> {
  const { env, url, person } = ctx, limit = pageLimit(url), since = Date.now() - PURGE_AFTER;
  const from = (readCursor(url, ['number', 'string']) ?? [Number.MAX_SAFE_INTEGER, '']) as [number, string];
  type DeletedRow = PageRow & { p_slug: string; p_name_en: string; p_name_ar: string };
  const query = (project: string | null) => env.DB.prepare(`SELECT p.*, pr.slug AS p_slug, pr.name_en AS p_name_en, pr.name_ar AS p_name_ar FROM pages p CROSS JOIN projects pr ON pr.id = p.project_id WHERE ${project === null ? '' : 'p.project_id = ? AND '}p.deleted_at IS NOT NULL AND p.deleted_at >= ? AND (p.deleted_at, p.id) < (?, ?) ORDER BY p.deleted_at DESC, p.id DESC LIMIT ?`).bind(...(project === null ? [] : [project]), since, ...from, limit + 1);
  const queries = person.isOwner ? [query(null)] : (await visibleProjects(env, person)).filter((p) => p.level >= MANAGER).map((p) => query(p.id));
  const found = queries.length === 0 ? [] : (await env.DB.batch<DeletedRow>(queries)).flatMap((r) => r.results);
  found.sort((a, b) => b.deleted_at! - a.deleted_at! || (a.id < b.id ? 1 : -1));
  const rows = found.slice(0, limit), last = rows.at(-1);
  return Response.json({
    items: rows.map((p) => ({ id: p.id, project: { slug: p.p_slug, name: { en: p.p_name_en, ar: p.p_name_ar } }, slug: p.slug, title: p.title, lang: p.lang, deletedAt: p.deleted_at, purgedAfter: p.deleted_at! + PURGE_AFTER })),
    next: found.length > limit && last ? encodeCursor([last.deleted_at, last.id]) : null,
  });
}

export async function restorePage(ctx: SignedIn): Promise<Response> {
  const { env, person } = ctx, id = ctx.params[0]!;
  const page = await env.DB.prepare('SELECT * FROM pages WHERE id = ?').bind(id).first<PageRow>();
  const level = page ? await levelOn(env, person, page.project_id) : 0;
  if (!page || level < 1 || page.deleted_at === null) throw notFound();
  if (level < MANAGER) throw refuse();
  const now = Date.now();
  // The purge takes it from 30 days on, so from then it can't come back.
  if (page.deleted_at < now - PURGE_AFTER + 60_000) throw notFound();
  const tags = (await tagsOf(env, [page.id])).get(page.id) ?? [], text = await entryTextOf(env, page.id, page.current_version);
  try {
    await env.DB.batch([
      stillManager(env, person.memberId, page.project_id),
      // Purge drops current_version first, so checking it here prevents restoring a half-purged page.
      env.DB.prepare("SELECT CASE WHEN EXISTS (SELECT 1 FROM page_versions WHERE page_id = ? AND n = ?) THEN 1 ELSE json('purged') END").bind(page.id, page.current_version),
      env.DB.prepare('UPDATE pages SET deleted_at = NULL, updated_at = MAX(updated_at + 1, ?) WHERE id = ? AND deleted_at = ?').bind(now, page.id, page.deleted_at),
      // Someone else restored or purged it first.
      env.DB.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('restored') END"),
      ...indexStatements(env, page.id, { title: page.title, summary: page.summary, tags }, text),
      auditStatement(env, person.memberId, 'page.restore', page.id),
    ]);
  } catch (error) {
    if (String(error).includes('malformed JSON')) {
      const level = await levelOn(env, person, page.project_id);
      if (level < 1) throw notFound();
      if (level < MANAGER) throw refuse();
      const exists = await env.DB.prepare('SELECT 1 FROM pages p JOIN page_versions v ON v.page_id = p.id AND v.n = p.current_version WHERE p.id = ?').bind(page.id).first();
      if (!exists) throw notFound();
      throw conflict('It was restored meanwhile.');
    }
    throw error;
  }
  ctx.ctx.waitUntil(notifyLive(env, page.project_id).catch(() => undefined));
  const project = await env.DB.prepare('SELECT slug FROM projects WHERE id = ?').bind(page.project_id).first<{ slug: string }>();
  return Response.json({ project: project!.slug, slug: page.slug });
}
