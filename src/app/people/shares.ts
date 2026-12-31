import { base64url, sha256Hex } from '../../shared/crypto';
import type { AppEnv } from '../../shared/env';
import { ApiError, conflict, invalid, notFound } from '../../shared/errors';
import { newId } from '../../shared/ids';
import { origins } from '../../shared/origin';
import { oneOf, onlyKeys, readJson } from '../api/body';
import { findPage, type PageRow } from '../api/pages';
import { contentUrl, viewerUrl } from '../contentUrl';
import { levelOn, openProject } from './access';
import type { AppContext, SignedIn } from './router';
import { auditStatement } from './session';

const DAY = 86_400_000;
const MANAGER = 4;
const MAX_SHARES = 20;
const SHARE_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const refuse = () => new ApiError('forbidden', 'Your level does not allow this.');

const stillManager = (env: AppEnv, memberId: string, projectId: string): D1PreparedStatement =>
  env.DB.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM members m WHERE m.id = ?1 AND m.removed_at IS NULL AND (
      m.role = 'owner' OR EXISTS (SELECT 1 FROM project_access x WHERE x.member_id = m.id AND x.project_id = ?2 AND x.level = 4)
    )
  ) THEN 1 ELSE json('forbidden') END`).bind(memberId, projectId);

async function managed(ctx: SignedIn): Promise<PageRow> {
  const { project, level } = await openProject(ctx.env, ctx.person, ctx.params[0]!, 1);
  const page = await findPage(ctx.env, project, ctx.params[1]!);
  if (level < MANAGER) throw refuse();
  return page;
}

function makeShareToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

interface ShareRow { id: string; created_at: number; expires_at: number | null; created_by: string; name: string | null }

/** Active (unrevoked, unexpired) guest share links for one page. Tokens are never returned again. */
export async function listShares(ctx: SignedIn): Promise<Response> {
  const page = await managed(ctx), now = Date.now();
  const { results } = await ctx.env.DB.prepare(
    `SELECT s.id, s.created_at, s.expires_at, s.created_by, m.name
     FROM page_shares s LEFT JOIN members m ON m.id = s.created_by
     WHERE s.page_id = ? AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at > ?)
     ORDER BY s.created_at DESC, s.id DESC LIMIT ?`,
  ).bind(page.id, now, MAX_SHARES).all<ShareRow>();
  return Response.json({
    items: results.map((r) => ({ id: r.id, createdAt: r.created_at, expiresAt: r.expires_at, createdBy: { id: r.created_by, name: r.name } })),
  });
}

/** Creates a revocable guest view link for one page. Default expiry: 7 days; null never expires. */
export async function createShare(ctx: SignedIn): Promise<Response> {
  const { env, person } = ctx, page = await managed(ctx), { body } = await readJson(ctx.request);
  onlyKeys(body, ['days']);
  const days = body.days === undefined ? 7 : body.days;
  if (days !== null && days !== 1 && days !== 7 && days !== 30) throw invalid('days must be 1, 7, 30, or null.');
  const now = Date.now(), id = newId('shr', now), token = makeShareToken(), tokenSha = await sha256Hex(token);
  const expiresAt = days === null ? null : now + days * DAY;
  try {
    await env.DB.batch([
      stillManager(env, person.memberId, page.project_id),
      env.DB.prepare("SELECT CASE WHEN EXISTS (SELECT 1 FROM pages WHERE id = ? AND deleted_at IS NULL) THEN 1 ELSE json('gone') END").bind(page.id),
      env.DB.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM page_shares WHERE page_id = ?1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?2)) < ?3 THEN 1 ELSE json('full') END`)
        .bind(page.id, now, MAX_SHARES),
      env.DB.prepare('INSERT INTO page_shares(id, page_id, token_sha256, created_by, created_at, expires_at) VALUES(?,?,?,?,?,?)')
        .bind(id, page.id, tokenSha, person.memberId, now, expiresAt),
      auditStatement(env, person.memberId, 'page.share', id),
    ]);
  } catch (error) {
    if (String(error).includes('malformed JSON')) {
      const level = await levelOn(env, person, page.project_id);
      if (level < 1) throw notFound();
      if (level < MANAGER) throw refuse();
      const alive = await env.DB.prepare('SELECT 1 FROM pages WHERE id = ? AND deleted_at IS NULL').bind(page.id).first();
      if (!alive) throw notFound();
      throw conflict('This page already has the maximum number of share links.');
    }
    throw error;
  }
  return Response.json({ id, url: `${origins(env).app}/share#${token}`, createdAt: now, expiresAt }, { status: 201 });
}

/** Revokes a share link immediately so new guest opens fail with 404. */
export async function revokeShare(ctx: SignedIn): Promise<Response> {
  const { env, person } = ctx, id = ctx.params[0]!;
  const share = await env.DB.prepare(
    'SELECT s.id, s.page_id, p.project_id FROM page_shares s JOIN pages p ON p.id = s.page_id AND p.deleted_at IS NULL WHERE s.id = ?',
  ).bind(id).first<{ id: string; page_id: string; project_id: string }>();
  const level = share ? await levelOn(env, person, share.project_id) : 0;
  if (!share || level < 1) throw notFound();
  if (level < MANAGER) throw refuse();
  const now = Date.now();
  try {
    await env.DB.batch([
      stillManager(env, person.memberId, share.project_id),
      env.DB.prepare('UPDATE page_shares SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').bind(now, share.id),
      env.DB.prepare("INSERT INTO audit(at, actor_type, actor_id, action, subject_id) SELECT ?, 'member', ?, 'page.share.revoke', ? WHERE changes() = 1")
        .bind(now, person.memberId, share.id),
    ]);
  } catch (error) {
    if (String(error).includes('malformed JSON')) {
      const current = await levelOn(env, person, share.project_id);
      throw current < 1 ? notFound() : refuse();
    }
    throw error;
  }
  return new Response(null, { status: 204 });
}

/** Unauthenticated guest view: validates a secret share token and mints sandboxed frame + viewer URLs for the page's latest version. */
export async function openShare(ctx: AppContext): Promise<Response> {
  const { env } = ctx, { body } = await readJson(ctx.request);
  onlyKeys(body, ['token', 'mode', 'lang']);
  if (typeof body.token !== 'string' || !SHARE_TOKEN.test(body.token)) throw notFound();
  const mode = body.mode === undefined ? 'dark' : oneOf(body.mode, 'mode', ['dark', 'light'] as const);
  const lang = body.lang === undefined ? 'en' : oneOf(body.lang, 'lang', ['en', 'ar'] as const);
  const tokenSha = await sha256Hex(body.token), now = Date.now();
  const row = await env.DB.prepare(
    `SELECT p.title, p.lang, v.id version_id, v.n, v.entry_path
     FROM page_shares s
     JOIN pages p ON p.id = s.page_id AND p.deleted_at IS NULL
     JOIN page_versions v ON v.page_id = p.id AND v.n = p.current_version
     WHERE s.token_sha256 = ? AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at > ?)`,
  ).bind(tokenSha, now).first<{ title: string; lang: 'en' | 'ar'; version_id: string; n: number; entry_path: string }>();
  if (!row) throw notFound();
  return Response.json({
    title: row.title,
    lang: row.lang,
    version: row.n,
    frame: await contentUrl(env, row.version_id, row.entry_path, mode, lang),
    viewer: await viewerUrl(env, row.version_id),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
