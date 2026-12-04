import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanUpPeople } from '../../../src/app/people/cleanUp';
import { forgetProviders } from '../../../src/app/people/oidcProvider';
import { checkedIssuer } from '../../../src/shared/origin';
import { call as agent, json as agentJson } from '../api/helpers';
import { b64 } from './authenticator';
import { api, call, code, cookieOf, count, enter, json, makeLink, one, seed, sql } from './helpers';

// A provider in the test itself: discovery, keys and the token endpoint answer through a mocked fetch. Nothing
// leaves the process, and no paid service is involved.
const ISSUER = 'https://idp.example.com';
const ON = { OIDC_ISSUER: ISSUER, OIDC_CLIENT_ID: 'lawh-test', OIDC_LABEL_EN: 'Example ID', OIDC_LABEL_AR: 'هوية المثال' };
const CALLBACK = 'http://localhost:8787/app-api/oidc/callback';
const encoder = new TextEncoder();
const text = (value: unknown) => b64(encoder.encode(JSON.stringify(value)));

type Claims = Record<string, unknown>;
interface Grant { sub: string; nonce: string; challenge: string; redirect: string; claims: Claims; header: Claims; signer: 'es' | 'rs' | 'other' }

class FakeProvider {
  grants = new Map<string, Grant>();
  tokenRequests: { body: URLSearchParams; authorization: string | null }[] = [];
  discovery: Claims = {};
  private constructor(private es: CryptoKeyPair, private rs: CryptoKeyPair, private other: CryptoKeyPair) {}

  static async make(): Promise<FakeProvider> {
    const ec = () => crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as Promise<CryptoKeyPair>;
    const rsa = crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as Promise<CryptoKeyPair>;
    const provider = new FakeProvider(await ec(), await rsa, await ec());
    provider.install();
    return provider;
  }

  private install(): void {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = new Request(input as RequestInfo, init);
      const url = new URL(request.url);
      if (url.href === `${ISSUER}/.well-known/openid-configuration`) {
        return Response.json({ issuer: ISSUER, authorization_endpoint: `${ISSUER}/authorize?tenant=t`, token_endpoint: `${ISSUER}/token`, jwks_uri: `${ISSUER}/jwks`, ...this.discovery });
      }
      if (url.href === `${ISSUER}/jwks`) {
        const pub = async (pair: CryptoKeyPair) => crypto.subtle.exportKey('jwk', pair.publicKey) as Promise<JsonWebKey>;
        return Response.json({ keys: [{ ...(await pub(this.es)), kid: 'es', use: 'sig', alg: 'ES256', key_ops: ['verify'] }, { ...(await pub(this.rs)), kid: 'rs', use: 'sig', alg: 'RS256' }] });
      }
      if (url.href === `${ISSUER}/token` && request.method === 'POST') {
        const body = new URLSearchParams(new TextDecoder().decode(await request.arrayBuffer()));
        this.tokenRequests.push({ body, authorization: request.headers.get('Authorization') });
        const grant = this.grants.get(body.get('code') ?? '');
        this.grants.delete(body.get('code') ?? '');
        const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(body.get('code_verifier') ?? ''))));
        if (!grant || grant.challenge !== challenge || grant.redirect !== body.get('redirect_uri') || body.get('grant_type') !== 'authorization_code') return Response.json({ error: 'invalid_grant' }, { status: 400 });
        return Response.json({ access_token: 'opaque', token_type: 'Bearer', id_token: await this.sign(grant) });
      }
      return new Response('not here', { status: 404 });
    });
  }

  async sign(grant: Grant): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const header = { alg: grant.signer === 'rs' ? 'RS256' : 'ES256', kid: grant.signer === 'rs' ? 'rs' : 'es', typ: 'JWT', ...grant.header };
    const claims = { iss: ISSUER, aud: 'lawh-test', sub: grant.sub, nonce: grant.nonce, iat: now, exp: now + 300, ...grant.claims };
    const signed = `${text(header)}.${text(claims)}`;
    if (header.alg === 'none') return `${signed}.`;
    const key = grant.signer === 'rs' ? this.rs.privateKey : grant.signer === 'other' ? this.other.privateKey : this.es.privateKey;
    const algorithm = grant.signer === 'rs' ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'ECDSA', hash: 'SHA-256' };
    return `${signed}.${b64(new Uint8Array(await crypto.subtle.sign(algorithm, key, encoder.encode(signed))))}`;
  }

  /** The person signs in at the provider, which sends the browser back with a code. Returns the callback's path. */
  approve(authorizeUrl: string, sub: string, change: { claims?: Claims; header?: Claims; signer?: Grant['signer']; nonce?: string } = {}): string {
    const url = new URL(authorizeUrl), q = url.searchParams, code = crypto.randomUUID();
    this.grants.set(code, { sub, nonce: change.nonce ?? q.get('nonce')!, challenge: q.get('code_challenge')!, redirect: q.get('redirect_uri')!, claims: change.claims ?? {}, header: change.header ?? {}, signer: change.signer ?? 'es' });
    return `/app-api/oidc/callback?code=${code}&state=${q.get('state')}`;
  }
}

let idp: FakeProvider;
beforeEach(async () => {
  forgetProviders();
  await seed();
  idp = await FakeProvider.make();
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const cookiesOf = (response: Response): string[] => response.headers.getSetCookie();
const sessionOf = (response: Response): string | undefined => cookiesOf(response).find((c) => c.startsWith('lawh-local=') && !c.startsWith('lawh-local=;'))?.split(';')[0];
const where = (response: Response) => [response.status, response.headers.get('Location')];

/** Starts at Lawh. Returns the provider's address and the browser's cookie. */
async function start(body: Record<string, string> = { purpose: 'sign_in' }, cookie?: string) {
  const response = await api('POST', body.purpose === 'link' ? '/identities' : '/oidc/start', { body: body.purpose === 'link' ? {} : body, cookie }, ON);
  expect(response.status, await response.clone().text()).toBe(200);
  return { url: (await json(response)).url as string, browser: cookieOf(response)! };
}
const back = (path: string, cookie: string | undefined, bindings: Partial<Cloudflare.Env> = ON) => call('GET', path, { cookie }, bindings);

async function linkFor(member: string, subject: string): Promise<string> {
  const id = `oid_${subject.toUpperCase().replace(/[^0-9A-Z]/g, '0').padEnd(26, '0').slice(0, 26)}`;
  const token = await makeLink(member === 'o' ? 'owner' : member === 'x' ? 'invite' : 'reset', member);
  await env.DB.prepare('INSERT INTO oidc_identities(id, issuer, subject, member_id, created_at, link_id) VALUES(?,?,?,?,1,(SELECT token_sha256 FROM access_links WHERE member_id = ? AND used_at IS NULL))')
    .bind(id, ISSUER, subject, member, member).run();
  expect(token).toBeTruthy();
  return id;
}

/** Signs in with the provider as `subject`, all the way. */
async function signInAs(subject: string, change?: Parameters<FakeProvider['approve']>[2]) {
  const { url, browser } = await start();
  return back(idp.approve(url, subject, change), browser);
}

describe('off unless configured', () => {
  it('has no button, every route answers 404, and nothing is fetched', async () => {
    const fetched = vi.mocked(globalThis.fetch);
    expect(await json(await api('GET', '/sign-in/methods'))).toEqual({ oidc: null });
    expect(await code(await api('POST', '/oidc/start', { body: { purpose: 'sign_in' } }))).toEqual([404, 'not_found']);
    expect(await code(await call('GET', '/app-api/oidc/callback?code=a&state=b'))).toEqual([404, 'not_found']);
    expect(await json(await api('GET', '/sign-in/methods', {}, { OIDC_ISSUER: ' ', OIDC_CLIENT_ID: 'c' }))).toEqual({ oidc: null });
    const { cookie } = await enter('m');
    for (const [method, path] of [['GET', '/identities'], ['POST', '/identities'], ['DELETE', `/identities/oid_${'0'.repeat(26)}`]] as const) {
      expect(await code(await api(method, path, { cookie })), path).toEqual([404, 'not_found']);
    }
    expect(fetched).not.toHaveBeenCalled();
  });

  it('shows the provider name when configured, and refuses a wrong setting', async () => {
    expect(await json(await api('GET', '/sign-in/methods', {}, ON))).toEqual({ oidc: { name: { en: 'Example ID', ar: 'هوية المثال' } } });
    expect(await json(await api('GET', '/sign-in/methods', {}, { OIDC_ISSUER: ISSUER, OIDC_CLIENT_ID: 'c' }))).toEqual({ oidc: { name: { en: 'idp.example.com', ar: 'idp.example.com' } } });
    for (const bad of [{ OIDC_ISSUER: 'http://idp.example.com', OIDC_CLIENT_ID: 'c' }, { OIDC_ISSUER: ISSUER }, { OIDC_ISSUER: `${ISSUER}?x=1`, OIDC_CLIENT_ID: 'c' }]) {
      expect((await api('GET', '/sign-in/methods', {}, bad)).status, JSON.stringify(bad)).toBe(500);
    }
  });

  it('checks the issuer like an origin, with an optional path', () => {
    for (const good of ['https://idp.example.com', 'https://idp.example.com/', 'https://idp.example.com/realms/lawh', 'https://login.example.com:8443/t/v2.0', 'http://localhost:9000']) expect(checkedIssuer(good)).toBe(good);
    for (const bad of ['http://idp.example.com', 'https://IDP.example.com', 'https://idp.example.com/a/../b', 'https://idp.example.com//a', 'https://u:p@idp.example.com', 'https://idp.example.com#x',
      'https://idp.example.com?x', 'https://idp.example.com:443', 'https://idp.example.com/a b', "https://idp.example.com/a'", 'idp.example.com', 'javascript:alert(1)']) expect(() => checkedIssuer(bad), bad).toThrow();
  });
});

describe('signing in', () => {
  it('asks with code, PKCE (S256), state and nonce, and binds the request to this browser', async () => {
    const response = await api('POST', '/oidc/start', { body: { purpose: 'sign_in' } }, ON);
    expect(cookiesOf(response)).toEqual([expect.stringMatching(/^lawh-oidc-local=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600$/)]);
    const url = new URL((await json(response)).url), q = url.searchParams;
    expect(`${url.origin}${url.pathname}`).toBe(`${ISSUER}/authorize`);
    expect(Object.fromEntries(q)).toEqual({
      tenant: 't', response_type: 'code', client_id: 'lawh-test', redirect_uri: CALLBACK, scope: 'openid',
      state: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), nonce: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), code_challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), code_challenge_method: 'S256',
    });
    const row = await one<Record<string, unknown>>('SELECT * FROM oidc_requests');
    expect(row).toMatchObject({ purpose: 'sign_in', issuer: ISSUER, member_id: null, session_id: null, link_id: null });
    // Only hashes of the state and of the browser's cookie are stored.
    expect(JSON.stringify(row)).not.toContain(q.get('state'));
    expect(JSON.stringify(row)).not.toContain(cookieOf(response)!.split('=')[1]);
    expect(row!.expires_at).toBe(Number(row!.created_at) + 600_000);
  });

  it('signs a linked member in, as that member, and writes it in the audit log', async () => {
    const identity = await linkFor('m', 'mona-at-idp');
    const response = await signInAs('mona-at-idp');
    expect(where(response)).toEqual([303, '/']);
    expect(cookiesOf(response)).toContain('lawh-oidc-local=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    expect(await json(await api('GET', '/me', { cookie: sessionOf(response) }))).toMatchObject({ id: 'm', name: 'Mona' });
    expect(await one('SELECT member_id, identity_id, passkey_id, approval_id FROM sessions')).toEqual({ member_id: 'm', identity_id: identity, passkey_id: null, approval_id: null });
    expect(await one("SELECT actor_id, subject_id FROM audit WHERE action = 'session.start'")).toEqual({ actor_id: 'm', subject_id: identity });
    expect((await one<{ last_used_at: number }>('SELECT last_used_at FROM oidc_identities'))!.last_used_at).toBeGreaterThan(1);
    // A public client: PKCE and the client id, no secret.
    expect(idp.tokenRequests).toHaveLength(1);
    expect(Object.fromEntries(idp.tokenRequests[0]!.body)).toEqual({ grant_type: 'authorization_code', code: expect.any(String), redirect_uri: CALLBACK, code_verifier: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), client_id: 'lawh-test' });
    expect(idp.tokenRequests[0]!.authorization).toBeNull();
    expect(await count('oidc_requests')).toBe(0);
  });

  it('accepts RS256, and a token whose audience lists the client with azp', async () => {
    await linkFor('m', 'mona');
    expect(sessionOf(await signInAs('mona', { signer: 'rs' }))).toBeTruthy();
    expect(sessionOf(await signInAs('mona', { claims: { aud: ['lawh-test', 'other'], azp: 'lawh-test' } }))).toBeTruthy();
  });

  it('refuses a subject that no member has linked, and adds nobody', async () => {
    const before = await count('members');
    const response = await signInAs('stranger');
    expect(where(response)).toEqual([303, '/?signin=no_account']);
    expect(sessionOf(response)).toBeUndefined();
    expect([await count('members'), await count('sessions'), await count('oidc_identities')]).toEqual([before, 0, 0]);
  });

  it('never matches by email', async () => {
    await linkFor('m', 'mona');
    expect(where(await signInAs('someone-else', { claims: { email: 'mona@example.com', email_verified: true } }))).toEqual([303, '/?signin=no_account']);
  });

  const now = () => Math.floor(Date.now() / 1000);
  it.each([
    ['a bad signature', { signer: 'other' as const }, 'bad signature'],
    ['another issuer', { claims: { iss: 'https://evil.example.com' } }, 'wrong issuer'],
    ['another audience', { claims: { aud: 'someone-else' } }, 'wrong audience'],
    ['several audiences without azp', { claims: { aud: ['lawh-test', 'other'] } }, 'wrong party'],
    ['another authorized party', { claims: { azp: 'other' } }, 'wrong party'],
    ['an expired token', { claims: { exp: now() - 120 } }, 'expired'],
    ['a token issued long ago', { claims: { iat: now() - 3600, exp: now() + 300 } }, 'issued at a wrong time'],
    ['a token from the future', { claims: { iat: now() + 600 } }, 'issued at a wrong time'],
    ['a token not valid yet', { claims: { nbf: now() + 600 } }, 'not yet valid'],
    ['another nonce', { nonce: 'a'.repeat(43) }, 'wrong nonce'],
    ['no nonce', { claims: { nonce: undefined } }, 'wrong nonce'],
    ['no subject', { claims: { sub: '' } }, 'no subject'],
    ['alg none', { header: { alg: 'none' } }, 'algorithm not allowed'],
    ['alg HS256', { header: { alg: 'HS256' } }, 'algorithm not allowed'],
    ['an unknown key', { header: { kid: 'nope' } }, 'unknown key'],
    ['a critical header', { header: { crit: ['x'] } }, 'bad token'],
  ])('refuses %s', async (_, change, reason) => {
    await linkFor('m', 'mona');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await signInAs('mona', change);
    expect(logged).toHaveBeenCalledWith('oidc', reason);
    expect(where(response)).toEqual([303, '/?signin=failed']);
    expect(sessionOf(response)).toBeUndefined();
    expect(await count('sessions')).toBe(0);
  });

  it('uses a request once, only in the browser that started it, and only for 10 minutes', async () => {
    await linkFor('m', 'mona');
    const { url, browser } = await start(), path = idp.approve(url, 'mona');
    expect(where(await back(path, undefined))).toEqual([303, '/?signin=expired']);
    // The planted request is gone too: the attacker's code can't be tried again elsewhere.
    expect(where(await back(path, browser))).toEqual([303, '/?signin=expired']);

    const second = await start(), other = await start();
    expect(where(await back(idp.approve(second.url, 'mona'), other.browser.replace(/=.*/, `=${'A'.repeat(43)}`)))).toEqual([303, '/?signin=expired']);

    const third = await start(), good = idp.approve(third.url, 'mona');
    expect(where(await back(good, third.browser))).toEqual([303, '/']);
    expect(where(await back(good, third.browser))).toEqual([303, '/?signin=expired']);

    const late = await start();
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 601_000);
    expect(where(await back(idp.approve(late.url, 'mona'), late.browser))).toEqual([303, '/?signin=expired']);
    vi.useRealTimers();
    for (const state of ['', 'x', '%27']) expect(where(await back(`/app-api/oidc/callback?code=c&state=${state}`, browser)), state).toEqual([303, '/?signin=expired']);
    await cleanUpPeople(env, Date.now() + 601_000);
    expect(await count('oidc_requests')).toBe(0);
  });

  it('keeps two sign-ins in two tabs of one browser apart', async () => {
    await linkFor('m', 'mona');
    const first = await start(), second = await start({ purpose: 'sign_in' }, first.browser);
    expect(second.browser).toBe(first.browser);
    expect(where(await back(idp.approve(first.url, 'mona'), first.browser))).toEqual([303, '/']);
    expect(where(await back(idp.approve(second.url, 'mona'), first.browser))).toEqual([303, '/']);
  });

  it('says so when the person cancels at the provider', async () => {
    const { url, browser } = await start(), state = new URL(url).searchParams.get('state');
    expect(where(await back(`/app-api/oidc/callback?error=access_denied&state=${state}`, browser))).toEqual([303, '/?signin=cancelled']);
  });

  it('refuses a provider whose discovery names another issuer', async () => {
    idp.discovery = { issuer: 'https://other.example.com' };
    expect(await code(await api('POST', '/oidc/start', { body: { purpose: 'sign_in' } }, ON))).toEqual([500, 'internal']);
    expect(await count('oidc_requests')).toBe(0);
  });

  it('sends the client secret, form-encoded, with Basic or in the body as the provider says', async () => {
    await linkFor('m', 'mona');
    const secret = { ...ON, OIDC_CLIENT_SECRET: 's3cr:et+/' };
    const run = async () => {
      const response = await api('POST', '/oidc/start', { body: { purpose: 'sign_in' } }, secret);
      return back(idp.approve((await json(response)).url, 'mona'), cookieOf(response), secret);
    };
    expect(where(await run())).toEqual([303, '/']);
    expect(idp.tokenRequests.at(-1)!.authorization).toBe(`Basic ${btoa('lawh-test:s3cr%3Aet%2B%2F')}`);
    expect(idp.tokenRequests.at(-1)!.body.has('client_secret')).toBe(false);
    forgetProviders();
    idp.discovery = { token_endpoint_auth_methods_supported: ['client_secret_post'] };
    expect(where(await run())).toEqual([303, '/']);
    expect(Object.fromEntries(idp.tokenRequests.at(-1)!.body)).toMatchObject({ client_id: 'lawh-test', client_secret: 's3cr:et+/' });
    expect(idp.tokenRequests.at(-1)!.authorization).toBeNull();
  });

  it('respects the switches as a passkey does: a member only while teams and the copy are on', async () => {
    await linkFor('m', 'mona');
    await linkFor('o', 'sara');
    await sql("UPDATE settings SET value_json='false' WHERE key='teams'");
    expect(where(await signInAs('mona'))).toEqual([303, '/?signin=off']);
    await sql("UPDATE settings SET value_json='false' WHERE key='instance'");
    const owner = await signInAs('sara');
    expect(where(owner)).toEqual([303, '/']);
    expect(await json(await api('GET', '/me', { cookie: sessionOf(owner) }, ON))).toMatchObject({ id: 'o', instance: false });
  });
});

describe('joining from a link', () => {
  it('joins from an invite: the link is used once, and the team and level are given', async () => {
    const token = await makeLink('invite', 'x');
    const { url, browser } = await start({ purpose: 'join', token });
    expect(await one('SELECT purpose, member_id FROM oidc_requests')).toEqual({ purpose: 'join', member_id: 'x' });
    const response = await back(idp.approve(url, 'lina'), browser);
    expect(where(response)).toEqual([303, '/']);
    expect(await json(await api('GET', '/me', { cookie: sessionOf(response) }))).toMatchObject({ id: 'x' });
    expect(await one("SELECT team_id, level FROM team_members WHERE member_id='x'")).toEqual({ team_id: 't1', level: 2 });
    expect((await one<{ joined_at: number }>("SELECT joined_at FROM members WHERE id='x'"))!.joined_at).toBeGreaterThan(1);
    expect(await count('access_links', "member_id='x' AND used_at IS NULL")).toBe(0);
    expect((await one<{ n: number }>("SELECT COUNT(*) n FROM audit WHERE action IN ('link.invite','identity.link') AND actor_id='x'"))!.n).toBe(2);
    expect(await code(await api('POST', '/oidc/start', { body: { purpose: 'join', token } }, ON))).toEqual([404, 'not_found']);
    // From now on the provider signs Lina in.
    expect(where(await signInAs('lina'))).toEqual([303, '/']);
  });

  it('refuses a link used meanwhile, and an account someone else has', async () => {
    const token = await makeLink('invite', 'x');
    const first = await start({ purpose: 'join', token });
    await sql("UPDATE access_links SET used_at=1 WHERE member_id='x'");
    expect(where(await back(idp.approve(first.url, 'lina'), first.browser))).toEqual([303, '/?signin=bad_link']);

    await linkFor('m', 'mona');
    await sql("INSERT INTO members(id,name,created_by,created_at) VALUES('y','Yara','o',1)");
    const yara = await makeLink('invite', 'y');
    const join = await start({ purpose: 'join', token: yara });
    expect(where(await back(idp.approve(join.url, 'mona'), join.browser))).toEqual([303, '/?signin=taken']);
    expect(await count('access_links', "member_id='y' AND used_at IS NULL")).toBe(1);
    expect(await one("SELECT joined_at FROM members WHERE id='y'")).toEqual({ joined_at: null });
  });

  it('a reset by the provider removes the old passkeys and sessions, and keeps the member', async () => {
    const old = await enter('m');
    await linkFor('o', 'sara');
    const owner = sessionOf(await signInAs('sara'))!;
    const reset = await json(await api('POST', '/people/m/reset', { cookie: owner }));
    const token = new URL(reset.url).hash.slice(1);
    const { url, browser } = await start({ purpose: 'join', token });
    const response = await back(idp.approve(url, 'mona-new'), browser);
    expect(where(response)).toEqual([303, '/settings/agents?reset=1']);
    expect((await api('GET', '/me', { cookie: old.cookie })).status).toBe(401);
    expect(await json(await api('GET', '/me', { cookie: sessionOf(response) }))).toMatchObject({ id: 'm' });
    expect([await count('passkeys', "member_id='m'"), await count('oidc_identities', "member_id='m'")]).toEqual([0, 1]);
  });
});

describe('linking to an account with a passkey', () => {
  async function link(cookie: string, subject: string) {
    const { url, browser } = await start({ purpose: 'link' }, cookie);
    expect(new URL(url).searchParams.get('prompt')).toBe('login');
    return back(idp.approve(url, subject), `${browser}; ${cookie}`);
  }

  it('links, keeps the same member and data, lists it, and unlinks; never the last way in', async () => {
    const { cookie } = await enter('m');
    expect(await json(await api('GET', '/identities', { cookie }, ON))).toEqual({ name: { en: 'Example ID', ar: 'هوية المثال' }, items: [] });
    expect(where(await link(cookie, 'mona'))).toEqual([303, '/settings?signin=linked']);
    const { items } = await json(await api('GET', '/identities', { cookie }, ON));
    expect(items).toEqual([{ id: expect.stringMatching(/^oid_[0-9A-Z]{26}$/), issuer: ISSUER, current: true, createdAt: expect.any(Number), lastUsedAt: null }]);
    expect(await one("SELECT actor_id, subject_id FROM audit WHERE action='identity.link'")).toEqual({ actor_id: 'm', subject_id: items[0].id });
    const viaProvider = sessionOf(await signInAs('mona'))!;
    expect(await json(await api('GET', '/me', { cookie: viaProvider }))).toMatchObject({ id: 'm' });
    // Linking again is fine and changes nothing.
    expect(where(await link(cookie, 'mona'))).toEqual([303, '/settings?signin=linked']);
    expect(await count('oidc_identities')).toBe(1);

    // With a linked sign-in, the last passkey can go; then the linked sign-in is the last way in.
    const passkey = (await json(await api('GET', '/passkeys', { cookie }))).items[0].id;
    expect((await api('DELETE', `/passkeys/${passkey}`, { cookie: viaProvider }, ON)).status).toBe(204);
    expect(await code(await api('DELETE', `/identities/${items[0].id}`, { cookie: viaProvider }, ON))).toEqual([409, 'conflict']);
    expect(await count('oidc_identities')).toBe(1);

    // Two linked sign-ins: one can go, and its sessions end.
    const second = await link(viaProvider, 'mona-work');
    expect(where(second)).toEqual([303, '/settings?signin=linked']);
    expect(await code(await api('DELETE', `/identities/${items[0].id}`, { cookie: viaProvider }, ON))).toEqual([204, '']);
    expect((await api('GET', '/me', { cookie: viaProvider })).status).toBe(401);
    expect(await one("SELECT subject_id FROM audit WHERE action='identity.unlink'")).toEqual({ subject_id: items[0].id });
    expect(await code(await api('DELETE', `/identities/oid_${'0'.repeat(26)}`, { cookie: sessionOf(await signInAs('mona-work')) }, ON))).toEqual([404, 'not_found']);
  });

  it("can't take someone else's account, or finish in another session", async () => {
    await linkFor('o', 'sara');
    const { cookie } = await enter('m');
    expect(where(await link(cookie, 'sara'))).toEqual([303, '/settings?signin=taken']);
    const { url, browser } = await start({ purpose: 'link' }, cookie);
    const other = await enter('o');
    expect(where(await back(idp.approve(url, 'mona'), `${browser}; ${other.cookie}`))).toEqual([303, '/settings?signin=expired']);
    expect(await count('oidc_identities', "member_id='m'")).toBe(0);
    // Signing out ends a link under way.
    const pending = await start({ purpose: 'link' }, cookie);
    await api('DELETE', '/sessions/current', { cookie });
    expect(await count('oidc_requests', "purpose='link'")).toBe(0);
    expect(where(await back(idp.approve(pending.url, 'mona'), `${pending.browser}; ${cookie}`))).toEqual([303, '/?signin=expired']);
  });

  it("removing a member removes their linked sign-ins, and they can't sign in", async () => {
    await linkFor('m', 'mona');
    const owner = (await enter('o')).cookie;
    const pending = await start({ purpose: 'join', token: await makeLink('reset', 'm') });
    expect((await api('DELETE', '/people/m', { cookie: owner })).status).toBe(204);
    expect([await count('oidc_identities'), await count('oidc_requests')]).toEqual([0, 0]);
    expect(where(await signInAs('mona'))).toEqual([303, '/?signin=no_account']);
    expect(where(await back(idp.approve(pending.url, 'mona'), pending.browser))).toEqual([303, '/?signin=expired']);
  });
});

describe('a session from the provider works like any other', () => {
  it('connects an agent and approves a device', async () => {
    await linkFor('o', 'sara');
    const cookie = sessionOf(await signInAs('sara'))!;
    await sql("INSERT INTO projects(id,slug,name_en,name_ar,created_at) VALUES('p1','one','One','واحد',1)");
    const started = await agentJson(await agent('/v1/connect', { method: 'POST', json: { secretSha256: 'e'.repeat(64), client: 'claude', machine: 'laptop' } }));
    expect((await api('POST', '/connect/look', { cookie, body: { code: started.code } })).status).toBe(200);
    const answered = await api('POST', '/connect/answer', { cookie, body: { id: started.id, code: started.code, agentName: 'claude-laptop', projects: ['one'] } });
    expect(answered.status).toBe(200);
    expect(await one('SELECT a.member_id FROM agent_keys k JOIN agents a ON a.id = k.agent_id WHERE k.id = ?', started.id)).toEqual({ member_id: 'o' });

    const device = await json(await api('POST', '/device'));
    expect((await api('POST', '/device/approve', { cookie, body: { id: device.id, code: device.code } })).status).toBe(204);
    const claimed = await api('POST', '/device/claim', { body: { id: device.id, secret: device.secret } });
    expect(await json(await api('GET', '/me', { cookie: cookieOf(claimed) }))).toMatchObject({ id: 'o' });
  });
});
