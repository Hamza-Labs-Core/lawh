// Optional sign-in with the copy's own OpenID Connect provider. Off (every route 404, no button) unless OIDC_ISSUER
// is set. Nobody is ever added by it: a provider's account signs in only once it is linked to a member, from a
// signed-in session or from a setup, invite or reset link, under the same triggers as a passkey.
import { equalInConstantTime, randomToken, sha256Hex } from '../../shared/crypto';
import type { AppEnv } from '../../shared/env';
import { ApiError, invalid, notFound } from '../../shared/errors';
import { newId } from '../../shared/ids';
import { origins } from '../../shared/origin';
import { membersAllowed } from '../../shared/switches';
import { onlyKeys, readJson } from '../api/body';
import { authorizationUrl, discover, exchange, type OidcConfig, oidcConfig } from './oidcProvider';
import { findLink, isRecovery, type Link, linkByHash, linkSwitchGuard } from './passkeys';
import type { AppContext, SignedIn } from './router';
import { auditStatement, findPerson, newSession, readCookie, sessionCookie } from './session';

const TEN_MINUTES = 600_000;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** At most this many linked sign-ins a person. */
const MOST = 10;

/** What the callback tells the app, in `?signin=`. */
type Outcome = 'linked' | 'no_account' | 'expired' | 'cancelled' | 'taken' | 'bad_link' | 'off' | 'failed';

function need(env: AppEnv): OidcConfig {
  const config = oidcConfig(env);
  if (!config) throw notFound();
  return config;
}

const redirectUri = (env: AppEnv): string => `${origins(env).app}/app-api/oidc/callback`;

// The browser that starts a sign-in keeps a random value in this cookie; the request row holds its SHA-256. A code
// and state taken from one browser and opened in another (a planted sign-in) find no match. SameSite=Lax: it comes
// back on the provider's top-level redirect, and on nothing a third site can post.
const browserCookieName = (env: AppEnv): string => (origins(env).app.startsWith('https:') ? '__Host-lawh-oidc' : 'lawh-oidc-local');
function browserCookie(env: AppEnv, value: string, maxAge: number): string {
  const secure = origins(env).app.startsWith('https:') ? '; Secure' : '';
  return `${browserCookieName(env)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

/** The provider's name for the app's buttons, or null when the copy has none. Reachable while signed out. */
export async function signInMethods(ctx: AppContext): Promise<Response> {
  const config = oidcConfig(ctx.env);
  return Response.json({ oidc: config ? { name: config.name } : null });
}

interface Start { purpose: 'sign_in' | 'link' | 'join'; memberId: string | null; sessionId: string | null; linkId: string | null }

/** Saves a single-use request and answers with the provider's address, which the app opens. */
async function begin(ctx: AppContext, config: OidcConfig, start: Start): Promise<Response> {
  const { env } = ctx;
  const provider = await discover(config).catch(() => { throw new ApiError('internal', 'The sign-in provider did not answer.'); });
  // A second sign-in in another tab of the same browser keeps the same value, so neither breaks the other.
  const kept = readCookie(ctx.request, browserCookieName(env));
  const browser = kept && TOKEN.test(kept) ? kept : randomToken();
  const state = randomToken(), nonce = randomToken(), verifier = randomToken(), now = Date.now();
  await env.DB.prepare(
    `INSERT INTO oidc_requests(state_sha256, browser_sha256, purpose, issuer, verifier, nonce, member_id, session_id, link_id, created_at, expires_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(await sha256Hex(state), await sha256Hex(browser), start.purpose, config.issuer, verifier, nonce, start.memberId, start.sessionId, start.linkId, now, now + TEN_MINUTES).run();
  const url = await authorizationUrl(config, provider, { redirectUri: redirectUri(env), state, nonce, verifier, login: start.purpose === 'link' });
  return Response.json({ url }, { headers: { 'Set-Cookie': browserCookie(env, browser, TEN_MINUTES / 1000) } });
}

/** Signing in, or joining from a setup, invite or reset link (its token in the body, as for a passkey). */
export async function startOidc(ctx: AppContext): Promise<Response> {
  const config = need(ctx.env), { body } = await readJson(ctx.request);
  if (body.purpose === 'sign_in') {
    onlyKeys(body, ['purpose']);
    return begin(ctx, config, { purpose: 'sign_in', memberId: null, sessionId: null, linkId: null });
  }
  if (body.purpose !== 'join') throw invalid('purpose must be sign_in or join.');
  onlyKeys(body, ['purpose', 'token']);
  const link = await findLink(ctx.env, body.token);
  return begin(ctx, config, { purpose: 'join', memberId: link.member_id, sessionId: null, linkId: link.hash });
}

/** Linking the provider's account to the signed-in person. The provider is asked to check who is there again. */
export async function startLinking(ctx: SignedIn): Promise<Response> {
  const config = need(ctx.env), { body } = await readJson(ctx.request);
  onlyKeys(body, []);
  const linked = await ctx.env.DB.prepare('SELECT id FROM oidc_identities WHERE member_id = ?').bind(ctx.person.memberId).all();
  if (linked.results.length >= MOST) throw invalid(`At most ${MOST} linked sign-ins.`);
  return begin(ctx, config, { purpose: 'link', memberId: ctx.person.memberId, sessionId: ctx.person.sessionId, linkId: null });
}

interface RequestRow { browser_sha256: string; purpose: Start['purpose']; issuer: string; verifier: string; nonce: string; member_id: string | null; session_id: string | null; link_id: string | null }

/** The provider sends the browser back here, as a top-level navigation. Every outcome is a redirect into the app. */
export async function oidcCallback(ctx: AppContext): Promise<Response> {
  const { env, request } = ctx, config = need(env), params = ctx.url.searchParams;
  const cookies: string[] = [browserCookie(env, '', 0)];
  const go = (to: string, outcome?: Outcome): Response => {
    const headers = new Headers({ Location: outcome ? `${to}?signin=${outcome}` : to });
    for (const cookie of cookies) headers.append('Set-Cookie', cookie);
    return new Response(null, { status: 303, headers });
  };
  const state = params.get('state');
  if (!state || !TOKEN.test(state)) return go('/', 'expired');
  const row = await env.DB.prepare('DELETE FROM oidc_requests WHERE state_sha256 = ? AND expires_at > ? RETURNING *')
    .bind(await sha256Hex(state), Date.now()).first<RequestRow>();
  if (!row) return go('/', 'expired');
  const home = row.purpose === 'link' ? '/settings' : '/';
  const browser = readCookie(request, browserCookieName(env));
  if (!browser || !TOKEN.test(browser) || !equalInConstantTime(await sha256Hex(browser), row.browser_sha256) || row.issuer !== config.issuer) return go(home, 'expired');
  if (params.has('error')) return go(home, params.get('error') === 'access_denied' ? 'cancelled' : 'failed');
  const code = params.get('code');
  if (!code || code.length > 4096 || !/^[\x21-\x7e]+$/.test(code)) return go(home, 'failed');
  let subject: string;
  try {
    subject = await exchange(config, await discover(config), { code, redirectUri: redirectUri(env), verifier: row.verifier, nonce: row.nonce });
  } catch (error) {
    // The kind only, never the token or a claim.
    console.error('oidc', error instanceof Error ? error.message : typeof error);
    return go(home, 'failed');
  }
  if (row.purpose === 'sign_in') return signInWith(ctx, config, subject, cookies, go);
  if (row.purpose === 'join') return joinWith(ctx, config, subject, row, cookies, go);
  return linkWith(ctx, config, subject, row, go);
}

async function signInWith(ctx: AppContext, config: OidcConfig, subject: string, cookies: string[], go: (to: string, outcome?: Outcome) => Response): Promise<Response> {
  const { env } = ctx;
  const identity = await env.DB.prepare(
    `SELECT i.id, i.member_id, m.role FROM oidc_identities i JOIN members m ON m.id = i.member_id
     WHERE i.issuer = ? AND i.subject = ? AND m.joined_at IS NOT NULL AND m.removed_at IS NULL`,
  ).bind(config.issuer, subject).first<{ id: string; member_id: string; role: string }>();
  // Never a new member: only the owner adds people, by invite.
  if (!identity) return go('/', 'no_account');
  if (identity.role !== 'owner' && !(await membersAllowed(env.DB))) return go('/', 'off');
  const session = await newSession(env, ctx.request, identity.member_id, { identityId: identity.id });
  try {
    await env.DB.batch([
      env.DB.prepare('UPDATE oidc_identities SET last_used_at = ? WHERE id = ?').bind(Date.now(), identity.id),
      session.statement,
      auditStatement(env, identity.member_id, 'session.start', identity.id),
    ]);
  } catch (error) {
    // Removed, or unlinked, at this moment.
    if (/not allowed|FOREIGN KEY/.test(String(error))) return go('/', 'failed');
    throw error;
  }
  cookies.push(sessionCookie(env, session.token));
  return go('/');
}

async function joinWith(ctx: AppContext, config: OidcConfig, subject: string, row: RequestRow, cookies: string[], go: (to: string, outcome?: Outcome) => Response): Promise<Response> {
  const { env } = ctx;
  let link: Link;
  try { link = await linkByHash(env, row.link_id!); } catch (error) {
    if (error instanceof ApiError) return go('/', error.code === 'feature_off' ? 'off' : 'bad_link');
    throw error;
  }
  if (link.member_id !== row.member_id) return go('/', 'bad_link');
  const id = newId('oid'), now = Date.now();
  const session = await newSession(env, ctx.request, link.member_id, { identityId: id });
  try {
    // The INSERT uses the link, by trigger, as a passkey's would: once, in date, for its own person, joining the team.
    // A reset by the same provider account first lets go of that account's old row; nothing is kept if the batch fails.
    await env.DB.batch([
      ...linkSwitchGuard(env, link),
      env.DB.prepare('DELETE FROM oidc_identities WHERE issuer = ? AND subject = ? AND member_id = ?').bind(config.issuer, subject, link.member_id),
      env.DB.prepare('INSERT INTO oidc_identities(id, issuer, subject, member_id, created_at, last_used_at, link_id) VALUES(?,?,?,?,?,?,?)')
        .bind(id, config.issuer, subject, link.member_id, now, now, link.hash),
      session.statement,
      auditStatement(env, link.member_id, `link.${link.kind}`, link.member_id),
      auditStatement(env, link.member_id, 'identity.link', id),
    ]);
  } catch (error) {
    const message = String(error);
    if (message.includes('malformed JSON')) return go('/', 'off');
    if (message.includes('UNIQUE constraint failed: oidc_identities')) return go('/', 'taken');
    if (message.includes('not allowed')) return go('/', 'bad_link');
    throw error;
  }
  cookies.push(sessionCookie(env, session.token));
  return go(isRecovery(link) ? '/settings/agents?reset=1' : '/');
}

async function linkWith(ctx: AppContext, config: OidcConfig, subject: string, row: RequestRow, go: (to: string, outcome?: Outcome) => Response): Promise<Response> {
  const { env } = ctx;
  // The session that asked must still be this browser's, and live.
  let person;
  try { person = await findPerson(ctx.request, env, ctx.ctx); } catch { return go('/settings', 'off'); }
  if (!person || person.sessionId !== row.session_id || person.memberId !== row.member_id) return go('/settings', 'expired');
  const owner = await env.DB.prepare('SELECT member_id FROM oidc_identities WHERE issuer = ? AND subject = ?').bind(config.issuer, subject).first<{ member_id: string }>();
  if (owner) return go('/settings', owner.member_id === person.memberId ? 'linked' : 'taken');
  const id = newId('oid');
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO oidc_identities(id, issuer, subject, member_id, created_at, session_id) VALUES(?,?,?,?,?,?)')
        .bind(id, config.issuer, subject, person.memberId, Date.now(), person.sessionId),
      auditStatement(env, person.memberId, 'identity.link', id),
    ]);
  } catch (error) {
    const message = String(error);
    if (message.includes('UNIQUE constraint failed: oidc_identities')) return go('/settings', 'taken');
    if (message.includes('not allowed')) return go('/settings', 'expired');
    throw error;
  }
  return go('/settings', 'linked');
}

export async function listIdentities(ctx: SignedIn): Promise<Response> {
  const config = need(ctx.env);
  const { results } = await ctx.env.DB.prepare('SELECT id, issuer, created_at, last_used_at FROM oidc_identities WHERE member_id = ?').bind(ctx.person.memberId)
    .all<{ id: string; issuer: string; created_at: number; last_used_at: number | null }>();
  return Response.json({
    name: config.name,
    items: results.map((i) => ({ id: i.id, issuer: i.issuer, current: i.issuer === config.issuer, createdAt: i.created_at, lastUsedAt: i.last_used_at })),
  });
}

/** Unlinking ends the sessions it started. The last way to sign in stays: a passkey, or another linked sign-in. */
export async function unlinkIdentity(ctx: SignedIn): Promise<Response> {
  const { env, person } = ctx, config = need(env), id = ctx.params[0]!;
  const gone = await env.DB.prepare(
    `DELETE FROM oidc_identities WHERE id = ? AND member_id = ? AND (issuer <> ? OR EXISTS (SELECT 1 FROM passkeys k WHERE k.member_id = ?)
     OR EXISTS (SELECT 1 FROM oidc_identities o WHERE o.member_id = ? AND o.id <> ? AND o.issuer = ?)) RETURNING id`,
  ).bind(id, person.memberId, config.issuer, person.memberId, person.memberId, id, config.issuer).first();
  if (!gone) {
    if (!(await env.DB.prepare('SELECT 1 FROM oidc_identities WHERE id = ? AND member_id = ?').bind(id, person.memberId).first())) throw notFound();
    throw new ApiError('conflict', 'The last way to sign in can\'t be removed.');
  }
  await auditStatement(env, person.memberId, 'identity.unlink', id).run();
  return new Response(null, { status: 204 });
}
