// A standard OpenID Connect relying party: discovery, the code exchange with PKCE, and the ID token's checks.
// Nothing here trusts an email address; a sign-in is the issuer and the subject.
import { base64url } from '../../shared/crypto';
import type { AppEnv } from '../../shared/env';
import { checkedIssuer } from '../../shared/origin';

export interface OidcConfig {
  issuer: string;
  clientId: string;
  /** Shown on buttons: "Continue with {name}". */
  name: { en: string; ar: string };
  secret: SecretsStoreSecret | string | undefined;
}

/** The copy's provider, or null when none is configured (the feature is off). A wrong setting fails loudly. */
export function oidcConfig(env: AppEnv): OidcConfig | null {
  const issuer = env.OIDC_ISSUER?.trim();
  if (!issuer) return null;
  checkedIssuer(issuer);
  const clientId = env.OIDC_CLIENT_ID?.trim() ?? '';
  if (!/^[\x21-\x7e]{1,255}$/.test(clientId)) throw new Error('OIDC_CLIENT_ID is missing or not valid');
  const label = (value: string | undefined) => (value ?? '').trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60);
  const en = label(env.OIDC_LABEL_EN) || new URL(issuer).hostname;
  return { issuer, clientId, name: { en, ar: label(env.OIDC_LABEL_AR) || en }, secret: env.OIDC_CLIENT_SECRET || undefined };
}

export interface Provider { authorization: string; token: string; jwks: string; authMethods: string[] | null }

const MINUTES_5 = 300_000;
const LIMIT = 64 * 1024;
const discovered = new Map<string, { until: number; provider: Provider }>();
const keySets = new Map<string, { until: number; keys: JsonWebKey[] }>();
/** For tests: forget what was fetched. */
export const forgetProviders = (): void => { discovered.clear(); keySets.clear(); };

export class ProviderError extends Error {}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const length = Number(response.headers.get('Content-Length') ?? '0');
  if (length > LIMIT) throw new ProviderError('too large');
  const text = await response.text();
  if (text.length > LIMIT) throw new ProviderError('too large');
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw new ProviderError('not JSON'); }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ProviderError('not an object');
  return body as Record<string, unknown>;
}

const get = (url: string): Promise<Response> =>
  fetch(url, { headers: { Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(10_000) });

/** An endpoint the provider names: https, or local http only for a local issuer. */
function endpoint(issuer: string, value: unknown): string {
  if (typeof value !== 'string') throw new ProviderError('missing endpoint');
  let url: URL;
  try { url = new URL(value); } catch { throw new ProviderError('bad endpoint'); }
  const local = new URL(issuer).protocol === 'http:' && url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  if ((url.protocol !== 'https:' && !local) || url.username || url.password || url.hash) throw new ProviderError('bad endpoint');
  return url.href;
}

/** `{issuer}/.well-known/openid-configuration`, kept 5 minutes. Its `issuer` must be exactly the configured one. */
export async function discover(config: OidcConfig, now = Date.now()): Promise<Provider> {
  const hit = discovered.get(config.issuer);
  if (hit && hit.until > now) return hit.provider;
  const response = await get(`${config.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`);
  if (response.status !== 200) throw new ProviderError('discovery failed');
  const body = await readJson(response);
  if (body.issuer !== config.issuer) throw new ProviderError('issuer mismatch');
  const methods = body.token_endpoint_auth_methods_supported;
  const provider: Provider = {
    authorization: endpoint(config.issuer, body.authorization_endpoint),
    token: endpoint(config.issuer, body.token_endpoint),
    jwks: endpoint(config.issuer, body.jwks_uri),
    authMethods: Array.isArray(methods) ? methods.filter((m): m is string => typeof m === 'string') : null,
  };
  discovered.set(config.issuer, { until: now + MINUTES_5, provider });
  return provider;
}

async function keysOf(provider: Provider, fresh: boolean, now: number): Promise<JsonWebKey[]> {
  const hit = keySets.get(provider.jwks);
  if (hit && hit.until > now && !fresh) return hit.keys;
  const response = await get(provider.jwks);
  if (response.status !== 200) throw new ProviderError('keys failed');
  const body = await readJson(response);
  if (!Array.isArray(body.keys)) throw new ProviderError('no keys');
  const keys = body.keys.filter((k): k is JsonWebKey => typeof k === 'object' && k !== null);
  keySets.set(provider.jwks, { until: now + MINUTES_5, keys });
  return keys;
}

// ---- The authorization request

export const pkceChallenge = async (verifier: string): Promise<string> =>
  base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));

export async function authorizationUrl(config: OidcConfig, provider: Provider, values: { redirectUri: string; state: string; nonce: string; verifier: string; login: boolean }): Promise<string> {
  const url = new URL(provider.authorization);
  const params: Record<string, string> = {
    response_type: 'code', client_id: config.clientId, redirect_uri: values.redirectUri, scope: 'openid',
    state: values.state, nonce: values.nonce, code_challenge: await pkceChallenge(values.verifier), code_challenge_method: 'S256',
  };
  if (values.login) params.prompt = 'login';
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url.href;
}

// ---- The code exchange

/** RFC 6749 section 2.3.1: the id and the secret are form-encoded before Basic. */
const formEncode = (value: string): string => new URLSearchParams({ v: value }).toString().slice(2);

async function clientSecret(config: OidcConfig): Promise<string | null> {
  if (config.secret === undefined) return null;
  const value = typeof config.secret === 'string' ? config.secret : await config.secret.get();
  if (!value) throw new ProviderError('client secret missing');
  return value;
}

/** Exchanges the code and returns the verified ID token's subject. */
export async function exchange(config: OidcConfig, provider: Provider, values: { code: string; redirectUri: string; verifier: string; nonce: string }, now = Date.now()): Promise<string> {
  const form = new URLSearchParams({ grant_type: 'authorization_code', code: values.code, redirect_uri: values.redirectUri, code_verifier: values.verifier });
  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  const secret = await clientSecret(config);
  if (secret === null) form.set('client_id', config.clientId);
  else if (provider.authMethods && !provider.authMethods.includes('client_secret_basic') && provider.authMethods.includes('client_secret_post')) {
    form.set('client_id', config.clientId);
    form.set('client_secret', secret);
  } else headers.Authorization = `Basic ${btoa(`${formEncode(config.clientId)}:${formEncode(secret)}`)}`;
  const response = await fetch(provider.token, { method: 'POST', headers, body: form, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  if (response.status !== 200) throw new ProviderError('token request failed');
  const body = await readJson(response);
  if (typeof body.id_token !== 'string') throw new ProviderError('no ID token');
  return verifyIdToken(config, provider, body.id_token, values.nonce, now);
}

// ---- The ID token

const SKEW = 60_000;
/** The token was just issued for this exchange; an older one is refused. */
const MAX_AGE = 600_000;

function decode(part: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(part)) throw new ProviderError('bad token');
  const text = atob(part.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (part.length % 4)) % 4));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

function decodeJson(part: string): Record<string, unknown> {
  let value: unknown;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(decode(part))); } catch { throw new ProviderError('bad token'); }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ProviderError('bad token');
  return value as Record<string, unknown>;
}

const ALGORITHMS = {
  ES256: { kty: 'EC', import: { name: 'ECDSA', namedCurve: 'P-256' }, verify: { name: 'ECDSA', hash: 'SHA-256' } },
  RS256: { kty: 'RSA', import: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, verify: { name: 'RSASSA-PKCS1-v1_5' } },
} as const;

function pick(keys: JsonWebKey[], alg: keyof typeof ALGORITHMS, kid: unknown): JsonWebKey | undefined {
  const usable = keys.filter((k) => k.kty === ALGORITHMS[alg].kty && (k.use === undefined || k.use === 'sig') && (k.alg === undefined || k.alg === alg)
    && (alg !== 'ES256' || k.crv === 'P-256'));
  if (typeof kid === 'string') return usable.find((k) => (k as { kid?: unknown }).kid === kid);
  return usable.length === 1 ? usable[0] : undefined;
}

async function importKey(alg: keyof typeof ALGORITHMS, jwk: JsonWebKey): Promise<CryptoKey> {
  // Only the key's own numbers: `key_ops`, `alg` or `use` would make some engines refuse it.
  const text = (value: unknown): string => { if (typeof value !== 'string') throw new ProviderError('bad key'); return value; };
  // RSA keys under 2048 bits are refused.
  if (alg === 'RS256' && decode(text(jwk.n)).length < 256) throw new ProviderError('bad key');
  const material: JsonWebKey = alg === 'ES256' ? { kty: 'EC', crv: 'P-256', x: text(jwk.x), y: text(jwk.y) } : { kty: 'RSA', n: text(jwk.n), e: text(jwk.e) };
  return crypto.subtle.importKey('jwk', material, ALGORITHMS[alg].import, false, ['verify']);
}

/** Signature (ES256 or RS256, never `none` or a shared secret), issuer, audience, times and nonce. Returns `sub`. */
export async function verifyIdToken(config: OidcConfig, provider: Provider, token: string, nonce: string, now = Date.now()): Promise<string> {
  if (token.length > 16_384) throw new ProviderError('token too large');
  const parts = token.split('.');
  if (parts.length !== 3) throw new ProviderError('bad token');
  const [head, payload, signature] = parts as [string, string, string];
  const header = decodeJson(head);
  const alg = header.alg;
  if (alg !== 'ES256' && alg !== 'RS256') throw new ProviderError('algorithm not allowed');
  if (header.crit !== undefined) throw new ProviderError('bad token');
  let jwk = pick(await keysOf(provider, false, now), alg, header.kid);
  // A provider that rotated its keys since they were kept.
  if (!jwk) jwk = pick(await keysOf(provider, true, now), alg, header.kid);
  if (!jwk) throw new ProviderError('unknown key');
  let key: CryptoKey;
  try { key = await importKey(alg, jwk); } catch { throw new ProviderError('bad key'); }
  const signed = new TextEncoder().encode(`${head}.${payload}`), raw = decode(signature);
  if (alg === 'ES256' && raw.length !== 64) throw new ProviderError('bad signature');
  if (!(await crypto.subtle.verify(ALGORITHMS[alg].verify, key, raw, signed))) throw new ProviderError('bad signature');
  const claims = decodeJson(payload);
  if (claims.iss !== config.issuer) throw new ProviderError('wrong issuer');
  const audience = claims.aud;
  const audiences = typeof audience === 'string' ? [audience] : Array.isArray(audience) && audience.every((a) => typeof a === 'string') ? audience as string[] : [];
  if (!audiences.includes(config.clientId)) throw new ProviderError('wrong audience');
  if ((audiences.length > 1 || claims.azp !== undefined) && claims.azp !== config.clientId) throw new ProviderError('wrong party');
  const seconds = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value * 1000 : NaN);
  const exp = seconds(claims.exp), iat = seconds(claims.iat);
  if (!(exp > now - SKEW)) throw new ProviderError('expired');
  if (!(iat <= now + SKEW && iat > now - MAX_AGE - SKEW)) throw new ProviderError('issued at a wrong time');
  if (claims.nbf !== undefined && !(seconds(claims.nbf) <= now + SKEW)) throw new ProviderError('not yet valid');
  if (typeof claims.nonce !== 'string' || claims.nonce !== nonce) throw new ProviderError('wrong nonce');
  if (typeof claims.sub !== 'string' || claims.sub.length === 0 || claims.sub.length > 255) throw new ProviderError('no subject');
  return claims.sub;
}
