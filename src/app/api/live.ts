import { base64url, equalInConstantTime, hmacHex, readSecret } from '../../shared/crypto';
import type { AppEnv } from '../../shared/env';
import { ApiError, invalid } from '../../shared/errors';
import { origins } from '../../shared/origin';
import { isOn } from '../../shared/switches';
import { openProject } from '../people/access';
import type { SignedIn } from '../people/router';
import { projectBySlug } from './auth';
import { onlyKeys, readJson, text } from './body';
import type { Context } from './router';

const TICKET_TTL_MS = 60_000;
const TICKET_FORMAT = /^([A-Za-z0-9_-]{8,512})\.([0-9a-f]{64})$/;

interface TicketPayload {
  k: string;
  p: string;
  e: number;
}

interface PersonTicketPayload {
  s: string;
  p: string;
  e: number;
}

function decodeBase64Url(input: string): string {
  const pad = input.replaceAll('-', '+').replaceAll('_', '/');
  const bytes = Uint8Array.from(atob(pad + '='.repeat((4 - (pad.length % 4)) % 4)), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** POST /v1/events/ticket — issues a 60-second signed WebSocket ticket for one project, behind the `live` switch. */
export async function getLiveTicket(ctx: Context): Promise<Response> {
  const { env, caller } = ctx;
  if (!(await isOn(env.DB, 'live'))) throw new ApiError('feature_off', 'This feature is off.');
  const { body } = await readJson(ctx.request);
  onlyKeys(body, ['project']);
  const slug = text(body.project, 'project', { min: 1, max: 80 }).trim();
  const project = await projectBySlug(env, caller, slug);

  const expiresAt = Date.now() + TICKET_TTL_MS;
  const payload = base64url(new TextEncoder().encode(JSON.stringify({ k: caller.keyId, p: project.id, e: expiresAt } satisfies TicketPayload)));
  const sig = await hmacHex(await readSecret(env.LIVE_KEY), `live:${payload}`);
  const ticket = `${payload}.${sig}`;
  const wsOrigin = origins(env).app.replace(/^http/, 'ws');
  const url = `${wsOrigin}/v1/events/live?ticket=${encodeURIComponent(ticket)}`;
  return Response.json({ url, expiresAt }, { status: 201 });
}

/** GET /v1/events/live?ticket=... — verifies the short-lived HMAC ticket and upgrades via the project's LiveProject DO. */
export async function connectLive(request: Request, env: AppEnv): Promise<Response> {
  if (!(await isOn(env.DB, 'live'))) throw new ApiError('feature_off', 'This feature is off.');
  const url = new URL(request.url);
  const ticket = url.searchParams.get('ticket') ?? '';
  const match = TICKET_FORMAT.exec(ticket);
  const failAuth = async (): Promise<never> => {
    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (!(await env.AUTH_LIMIT.limit({ key: ip })).success) {
      throw new ApiError('rate_limited', 'Too many requests.');
    }
    throw new ApiError('unauthorized', 'Invalid or expired ticket.');
  };
  if (!match) await failAuth();

  const [, encoded, sig] = match!;
  const expectedSig = await hmacHex(await readSecret(env.LIVE_KEY), `live:${encoded!}`);
  if (!equalInConstantTime(sig!, expectedSig)) await failAuth();

  let parsed: Partial<TicketPayload>;
  try {
    parsed = JSON.parse(decodeBase64Url(encoded!)) as Partial<TicketPayload>;
  } catch {
    await failAuth();
    throw new ApiError('unauthorized', 'Invalid or expired ticket.');
  }
  const now = Date.now();
  if (
    typeof parsed.k !== 'string' || !parsed.k ||
    typeof parsed.p !== 'string' || !parsed.p ||
    typeof parsed.e !== 'number' || !Number.isSafeInteger(parsed.e) || parsed.e <= now
  ) {
    await failAuth();
  }

  if (!(await env.KEY_LIMIT.limit({ key: parsed.k! })).success) throw new ApiError('rate_limited', 'Too many requests.');
  if ((request.headers.get('Upgrade') ?? '').toLowerCase() !== 'websocket') {
    throw invalid('WebSocket upgrade required.');
  }

  const stub = env.LIVE.get(env.LIVE.idFromName(parsed.p!));
  const headers = new Headers({ Upgrade: 'websocket' });
  headers.set('X-Lawh-Key-Id', parsed.k!);
  headers.set('X-Lawh-Project', parsed.p!);
  return stub.fetch('https://live/connect', { method: 'GET', headers });
}

/** POST /app-api/live/ticket — issues a 60-second signed WebSocket ticket for one project the signed-in person can view. */
export async function getPersonLiveTicket(ctx: SignedIn): Promise<Response> {
  const { env, person } = ctx;
  if (!(await isOn(env.DB, 'live'))) throw new ApiError('feature_off', 'This feature is off.');
  const { body } = await readJson(ctx.request);
  onlyKeys(body, ['project']);
  const slug = text(body.project, 'project', { min: 1, max: 80 }).trim();
  const { project } = await openProject(env, person, slug, 1);

  const expiresAt = Date.now() + TICKET_TTL_MS;
  const payload = base64url(new TextEncoder().encode(JSON.stringify({ s: await liveSessionTag(env, person.sessionId), p: project.id, e: expiresAt } satisfies PersonTicketPayload)));
  const sig = await hmacHex(await readSecret(env.LIVE_KEY), `live-person:${payload}`);
  const ticket = `${payload}.${sig}`;
  const wsOrigin = origins(env).app.replace(/^http/, 'ws');
  const url = `${wsOrigin}/app-api/live?ticket=${encodeURIComponent(ticket)}`;
  return Response.json({ url, expiresAt }, { status: 201 });
}

/** GET /app-api/live?ticket=... — verifies a browser person's signed ticket and upgrades via the project's LiveProject DO. */
export async function connectPersonLive(ctx: SignedIn): Promise<Response> {
  const { request, env } = ctx;
  if (!(await isOn(env.DB, 'live'))) throw new ApiError('feature_off', 'This feature is off.');
  const origin = request.headers.get('Origin');
  if (origin !== origins(env).app) {
    throw new ApiError('forbidden', 'Not from this app.');
  }

  const url = new URL(request.url);
  const ticket = url.searchParams.get('ticket') ?? '';
  const match = TICKET_FORMAT.exec(ticket);
  const failAuth = async (): Promise<never> => {
    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (!(await env.AUTH_LIMIT.limit({ key: ip })).success) {
      throw new ApiError('rate_limited', 'Too many requests.');
    }
    throw new ApiError('unauthorized', 'Invalid or expired ticket.');
  };
  if (!match) await failAuth();

  const [, encoded, sig] = match!;
  const expectedSig = await hmacHex(await readSecret(env.LIVE_KEY), `live-person:${encoded!}`);
  if (!equalInConstantTime(sig!, expectedSig)) await failAuth();

  let parsed: Partial<PersonTicketPayload>;
  try {
    parsed = JSON.parse(decodeBase64Url(encoded!)) as Partial<PersonTicketPayload>;
  } catch {
    await failAuth();
    throw new ApiError('unauthorized', 'Invalid or expired ticket.');
  }
  const now = Date.now();
  if (
    typeof parsed.s !== 'string' || !parsed.s ||
    typeof parsed.p !== 'string' || !parsed.p ||
    typeof parsed.e !== 'number' || !Number.isSafeInteger(parsed.e) || parsed.e <= now
  ) {
    await failAuth();
  }

  const sessionTag = await liveSessionTag(env, ctx.person.sessionId);
  if (!equalInConstantTime(parsed.s!, sessionTag)) await failAuth();
  if (!(await env.KEY_LIMIT.limit({ key: `sess:${sessionTag}` })).success) throw new ApiError('rate_limited', 'Too many requests.');
  if ((request.headers.get('Upgrade') ?? '').toLowerCase() !== 'websocket') {
    throw invalid('WebSocket upgrade required.');
  }

  const stub = env.LIVE.get(env.LIVE.idFromName(parsed.p!));
  const headers = new Headers({ Upgrade: 'websocket' });
  headers.set('X-Lawh-Key-Id', `sess:${sessionTag}`);
  headers.set('X-Lawh-Session', ctx.person.sessionId);
  headers.set('X-Lawh-Project', parsed.p!);
  return stub.fetch('https://live/connect', { method: 'GET', headers });
}

/** Sends a best-effort `{ seq }` ping to the project's LiveProject DO when the `live` switch is on. */
export async function notifyLive(env: AppEnv, projectId: string): Promise<void> {
  if (!(await isOn(env.DB, 'live'))) return;
  const row = await env.DB.prepare('SELECT MAX(seq) AS seq FROM events WHERE project_id = ?').bind(projectId).first<{ seq: number | null }>();
  if (!row?.seq || row.seq < 1) return;
  const stub = env.LIVE.get(env.LIVE.idFromName(projectId));
  await stub.fetch('https://live/ping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seq: row.seq }),
  });
}

export async function notifyLiveBySlug(env: AppEnv, slug: string): Promise<void> {
  if (!(await isOn(env.DB, 'live'))) return;
  const project = await env.DB.prepare('SELECT id FROM projects WHERE slug = ?').bind(slug).first<{ id: string }>();
  if (project) await notifyLive(env, project.id);
}

export async function liveSessionTag(env: AppEnv, sessionId: string): Promise<string> {
  return (await hmacHex(await readSecret(env.LIVE_KEY), `live-sess:${sessionId}`)).slice(0, 32);
}

async function closeProjects(env: AppEnv, tag?: string, projectIds?: readonly string[]): Promise<void> {
  const close = async (id: string) => {
    const endpoint = tag ? `https://live/close-tag?tag=${encodeURIComponent(tag)}` : 'https://live/close';
    const response = await env.LIVE.get(env.LIVE.idFromName(id)).fetch(endpoint, { method: 'POST' });
    if (!response.ok) throw new Error('Live project teardown failed.');
  };
  if (projectIds) {
    await Promise.all(projectIds.map(close));
    return;
  }
  let after = '';
  for (;;) {
    const { results } = await env.DB.prepare('SELECT id FROM projects WHERE id > ? ORDER BY id LIMIT 100').bind(after).all<{ id: string }>();
    await Promise.all(results.map(({ id }) => close(id)));
    if (results.length < 100) return;
    after = results.at(-1)!.id;
  }
}

export const closeAllLive = (env: AppEnv) => closeProjects(env);
export const closeLiveByTag = (env: AppEnv, tag: string, projectIds?: readonly string[]) => closeProjects(env, tag, projectIds);
