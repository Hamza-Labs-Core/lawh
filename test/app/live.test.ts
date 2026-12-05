import { runInDurableObject } from 'cloudflare:test';
import type { LiveProject } from '../../src/app/live';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { call, code, json, makeKey, publish, seed, sql } from './api/helpers';
import { api, enter, one } from './people/helpers';

beforeEach(seed);

describe('S20 live pings: switch, tickets, Durable Object WebSockets, limits, and alarms', () => {
  it('toggles the live switch (owner only) and gates /v1/events/ticket and /v1/events/live behind it', async () => {
    const { cookie: owner } = await enter('o');
    const { cookie: mona } = await enter('m');
    const { token } = await makeKey();

    // Off by default -> 404 feature_off.
    expect(await code(await call('/v1/events/ticket', { method: 'POST', token, json: { project: 'one' } }))).toEqual([404, 'feature_off']);
    expect(await code(await call('/v1/events/live?ticket=bad.ticket'))).toEqual([404, 'feature_off']);

    // Non-owner cannot toggle live switch.
    expect(await code(await api('PUT', '/switches/live', { cookie: mona, body: { on: true } }))).toEqual([403, 'forbidden']);

    // Owner toggles live on -> reflected in /settings and audit log.
    expect(await json(await api('PUT', '/switches/live', { cookie: owner, body: { on: true } }))).toEqual({ live: true });
    expect((await json(await api('GET', '/settings', { cookie: owner }))).live).toBe(true);
    expect(await one("SELECT action FROM audit WHERE action='live.on'")).toEqual({ action: 'live.on' });

    // Owner turns live off -> 404 feature_off again.
    expect(await json(await api('PUT', '/switches/live', { cookie: owner, body: { on: false } }))).toEqual({ live: false });
    expect(await code(await call('/v1/events/ticket', { method: 'POST', token, json: { project: 'one' } }))).toEqual([404, 'feature_off']);
    expect(await one("SELECT action FROM audit WHERE action='live.off'")).toEqual({ action: 'live.off' });
  });

  it('issues 60-second signed tickets for accessible projects and rejects invalid, tampered, or non-WS upgrades', async () => {
    await sql("INSERT INTO settings(key, value_json, updated_at) VALUES('live', 'true', 1) ON CONFLICT(key) DO UPDATE SET value_json='true'");
    const { token: ownerTok } = await makeKey();
    const { token: limitedTok } = await makeKey({ projects: ['p1'] });

    // Inaccessible or missing project -> 404.
    expect(await code(await call('/v1/events/ticket', { method: 'POST', token: limitedTok, json: { project: 'two' } }))).toEqual([404, 'not_found']);
    expect(await code(await call('/v1/events/ticket', { method: 'POST', token: ownerTok, json: { project: 'missing' } }))).toEqual([404, 'not_found']);

    // Valid ticket -> 201 with ws:// URL and ~60s expiry.
    const before = Date.now();
    const res = await call('/v1/events/ticket', { method: 'POST', token: limitedTok, json: { project: 'one' } });
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(body.url).toMatch(/^ws:\/\/localhost:8787\/v1\/events\/live\?ticket=/);
    expect(body.expiresAt).toBeGreaterThanOrEqual(before + 55_000);
    expect(body.expiresAt).toBeLessThanOrEqual(before + 65_000);

    const parsedUrl = new URL(body.url);
    const ticket = parsedUrl.searchParams.get('ticket')!;
    // Without Upgrade: websocket -> 422 invalid.
    expect(await code(await call(`/v1/events/live?ticket=${encodeURIComponent(ticket)}`))).toEqual([422, 'invalid']);

    // Tampered signature -> 401 unauthorized.
    const tampered = `${ticket.slice(0, -1)}${ticket.endsWith('0') ? '1' : '0'}`;
    expect(await code(await call(`/v1/events/live?ticket=${encodeURIComponent(tampered)}`, { headers: { Upgrade: 'websocket' } }))).toEqual([401, 'unauthorized']);
    expect(await code(await call('/v1/events/live?ticket=garbage', { headers: { Upgrade: 'websocket' } }))).toEqual([401, 'unauthorized']);
  });

  it('connects WebSockets via LiveProject DO, broadcasts { seq } pings, ignores client messages, enforces 5-per-key cap, and expires sockets', async () => {
    await sql("INSERT INTO settings(key, value_json, updated_at) VALUES('live', 'true', 1) ON CONFLICT(key) DO UPDATE SET value_json='true'");
    const stub = env.LIVE.get(env.LIVE.idFromName('p1'));

    // Unknown DO path returns 404.
    expect((await stub.fetch('https://live/')).status).toBe(404);

    // Connect via full Worker route with a real signed ticket!
    const { token } = await makeKey({ projects: ['p1'] });
    const { url } = await json(await call('/v1/events/ticket', { method: 'POST', token, json: { project: 'one' } }));
    const wsPath = new URL(url).pathname + new URL(url).search;

    const reject = vi.fn(async () => ({ success: false }));
    expect(await code(await call(wsPath, { headers: { Upgrade: 'websocket' } }, { KEY_LIMIT: { limit: reject } }))).toEqual([429, 'rate_limited']);
    expect(reject).toHaveBeenCalledOnce();
    const sockets: WebSocket[] = [];
    const received: string[] = [];
    for (let i = 0; i < 5; i++) {
      const upgradeRes = await call(wsPath, { headers: { Upgrade: 'websocket' } });
      expect(upgradeRes.status).toBe(101);
      const ws = upgradeRes.webSocket!;
      ws.accept();
      if (i === 0) ws.addEventListener('message', (ev) => received.push(String(ev.data)));
      sockets.push(ws);
    }

    // 6th connection for the SAME key in the same project gets 429 rate_limited!
    const sixth = await call(wsPath, { headers: { Upgrade: 'websocket' } });
    expect(sixth.status).toBe(429);

    // Incoming client messages are ignored without error.
    sockets[0]!.send('hello-should-be-ignored');

    // Publishing a page commits an event and sends a `{ seq }` ping to connected WebSockets!
    const pubRes = await publish(token, { 'index.html': '<p>live</p>' }, { page: { title: 'Live Page' } });
    expect(pubRes.status).toBe(200);

    // Direct DO ping also delivers `{ seq: 999 }` cleanly.
    const pingRes = await stub.fetch('https://live/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seq: 999 }),
    });
    expect(pingRes.status).toBe(204);

    // Wait briefly for message delivery.
    await new Promise((r) => setTimeout(r, 50));
    expect(received.some((m) => m === '{"seq":999}')).toBe(true);

    // A short-lived socket expires and is closed/skipped on ping.
    const expKey = await makeKey({ expiresAt: Date.now() + 200 });
    const expRes = await stub.fetch('https://live/connect', {
      method: 'GET',
      headers: {
        Upgrade: 'websocket',
        'X-Lawh-Key-Id': expKey.id,
        'X-Lawh-Project': 'p1',
      },
    });
    expect(expRes.status).toBe(101);
    const expWs = expRes.webSocket!;
    expWs.accept();
    const expMessages: string[] = [];
    expWs.addEventListener('message', (ev) => expMessages.push(String(ev.data)));
    await new Promise((r) => setTimeout(r, 220));
    await stub.fetch('https://live/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seq: 1000 }),
    });
    expect(expMessages).toEqual([]);

    // Replaying a ticket after its key expires cannot reopen the socket.
    const staleRes = await stub.fetch('https://live/connect', {
      method: 'GET',
      headers: {
        Upgrade: 'websocket',
        'X-Lawh-Key-Id': expKey.id,
        'X-Lawh-Project': 'p1',
      },
    });
    expect(staleRes.status).toBe(401);

    // Turning the live switch off immediately closes established project sockets!
    const { cookie: owner } = await enter('o');
    let closedCount = 0;
    for (const ws of sockets) ws.addEventListener('close', () => { closedCount++; });
    expect((await api('PUT', '/switches/live', { cookie: owner, body: { on: false } })).status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(closedCount).toBe(sockets.length);
    expWs.close();
  });

  it('issues person live tickets for viewers+, enforces origin/session/domain separation, and pushes { seq } pings to browsers', async () => {
    const { cookie: owner } = await enter('o');
    const { cookie: mona } = await enter('m');
    const { token: agentTok } = await makeKey({ projects: ['p1'] });

    // Off by default -> 404 feature_off and /me reports live: false.
    expect((await json(await api('GET', '/me', { cookie: owner }))).live).toBe(false);
    expect(await code(await api('POST', '/live/ticket', { cookie: owner, body: { project: 'one' } }))).toEqual([404, 'feature_off']);
    expect(await code(await api('GET', '/live?ticket=bad.ticket', { cookie: owner }))).toEqual([404, 'feature_off']);

    // Turn live on -> /me reports live: true.
    expect((await api('PUT', '/switches/live', { cookie: owner, body: { on: true } })).status).toBe(200);
    expect((await json(await api('GET', '/me', { cookie: owner }))).live).toBe(true);

    // Member without project access gets 404; viewer gets 201.
    expect(await code(await api('POST', '/live/ticket', { cookie: mona, body: { project: 'three' } }))).toEqual([404, 'not_found']);
    await sql("UPDATE team_members SET level=1, set_by='o' WHERE team_id='t1' AND member_id='m'");
    const ticketRes = await api('POST', '/live/ticket', { cookie: mona, body: { project: 'one' } });
    expect(ticketRes.status).toBe(201);
    const { url } = await json(ticketRes);
    expect(url).toMatch(/^ws:\/\/localhost:8787\/app-api\/live\?ticket=/);
    const wsPath = new URL(url).pathname.replace(/^\/app-api/, '') + new URL(url).search;

    // Cross-domain separation: a person ticket is rejected by /v1/events/live, and an agent ticket is rejected by /app-api/live.
    const personTicket = new URL(url).searchParams.get('ticket')!;
    expect(await code(await call(`/v1/events/live?ticket=${encodeURIComponent(personTicket)}`, { headers: { Upgrade: 'websocket' } }))).toEqual([401, 'unauthorized']);
    const { url: agentUrl } = await json(await call('/v1/events/ticket', { method: 'POST', token: agentTok, json: { project: 'one' } }));
    const agentTicket = new URL(agentUrl).searchParams.get('ticket')!;
    expect(await code(await api('GET', `/live?ticket=${encodeURIComponent(agentTicket)}`, { cookie: mona, headers: { Upgrade: 'websocket' } }))).toEqual([401, 'unauthorized']);

    const payload = JSON.parse(atob(personTicket.split('.')[0]!.replaceAll('-', '+').replaceAll('_', '/')));
    expect(payload.s).toMatch(/^[a-f0-9]{32}$/);
    expect(await code(await call('/app-api' + wsPath, { headers: { Cookie: mona, Upgrade: 'websocket' } }))).toEqual([403, 'forbidden']);
    expect(await code(await api('GET', wsPath, { headers: { Upgrade: 'websocket' } }))).toEqual([401, 'unauthorized']);
    expect(await code(await api('GET', wsPath, { cookie: owner, headers: { Upgrade: 'websocket' } }))).toEqual([401, 'unauthorized']);
    // Wrong Origin header -> 403 forbidden; missing Upgrade header -> 422 invalid.
    expect(await code(await api('GET', wsPath, { cookie: mona, headers: { Origin: 'https://evil.example', Upgrade: 'websocket' } }))).toEqual([403, 'forbidden']);
    expect(await code(await api('GET', wsPath, { cookie: mona }))).toEqual([422, 'invalid']);

    const deny = { limit: async () => ({ success: false }) };
    expect(await code(await api('GET', wsPath, { cookie: mona, headers: { Upgrade: 'websocket' } }, { KEY_LIMIT: deny }))).toEqual([429, 'rate_limited']);
    // Real WebSocket upgrade through the full Worker succeeds (HTTP 101 not broken by withHeaders).
    const upgradeRes = await api('GET', wsPath, { cookie: mona, headers: { Upgrade: 'websocket' } }, { SIGNIN_LIMIT: deny });
    expect(upgradeRes.status).toBe(101);
    const ws = upgradeRes.webSocket!;
    ws.accept();
    const received: string[] = [];
    ws.addEventListener('message', (ev) => received.push(String(ev.data)));

    // Agent publish pushes a `{ seq }` ping directly to the connected browser WebSocket.
    const pubRes = await publish(agentTok, { 'index.html': '<p>hello live browser</p>' }, { page: { title: 'Browser Live' } });
    expect(pubRes.status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(received.length).toBeGreaterThan(0);
    expect(JSON.parse(received[0]!)).toEqual({ seq: expect.any(Number) });

    // Once the person signs out (session revoked), their live socket closes immediately and their ticket can no longer open a new socket.
    const sessionClosed = new Promise((resolve) => ws.addEventListener('close', resolve, { once: true }));
    expect((await api('DELETE', '/sessions/current', { cookie: mona })).status).toBe(204);
    await sessionClosed;
    expect(await code(await api('GET', wsPath, { cookie: mona, headers: { Upgrade: 'websocket' } }))).toEqual([401, 'unauthorized']);
  });
});

it.each(['key', 'off', 'takeover', 'teams', 'remove'])('closes member sockets on %s and leaves unrelated owners connected', async (action) => {
  const { cookie } = await enter('o'), agent = 'agt_' + '1'.repeat(26);
  await sql(`INSERT INTO agents(id,member_id,name,created_at) VALUES('${agent}','m','member bot',1)`,
    "INSERT INTO settings VALUES('live','true',1)");
  const member = await makeKey({ agent, projects: ['p1'] });
  async function open(token: string) {
    const { url } = await json(await call('/v1/events/ticket', { method: 'POST', token, json: { project: 'one' } }));
    const target = new URL(url), path = target.pathname + target.search;
    const socket = (await call(path, { headers: { Upgrade: 'websocket' } })).webSocket!;
    socket.accept();
    return { socket, path };
  }
  const owner = await open((await makeKey()).token), client = await open(member.token);
  const closed = new Promise((resolve) => client.socket.addEventListener('close', resolve, { once: true }));
  if (action === 'teams') await api('PUT', '/switches/teams', { cookie, body: { on: false } });
  if (action === 'key') await api('DELETE', '/agent-keys/' + member.id, { cookie });
  if (action === 'off') await api('PUT', '/agents/' + agent + '/off', { cookie, body: { off: true } });
  if (action === 'takeover') await api('POST', '/agents/' + agent + '/take-over', { cookie });
  if (action === 'remove') await api('DELETE', '/people/m', { cookie });
  await closed;
  expect((await call(client.path, { headers: { Upgrade: 'websocket' } })).status).not.toBe(101);
  expect(owner.socket.readyState).toBe(WebSocket.OPEN);
  owner.socket.close();
});

it('closes all live sockets including owners when instance switch turns off', async () => {
  const { cookie } = await enter('o');
  await sql("INSERT INTO settings VALUES('live','true',1)");
  const { token } = await makeKey({ projects: ['p1'] });
  const { url } = await json(await call('/v1/events/ticket', { method: 'POST', token, json: { project: 'one' } }));
  const target = new URL(url), path = target.pathname + target.search;
  const socket = (await call(path, { headers: { Upgrade: 'websocket' } })).webSocket!;
  socket.accept();
  const closed = new Promise((resolve) => socket.addEventListener('close', resolve, { once: true }));
  expect((await api('PUT', '/switches/instance', { cookie, body: { on: false } })).status).toBe(204);
  await closed;
  expect((await call(path, { headers: { Upgrade: 'websocket' } })).status).toBe(404);
});

it('enforces the project cap across different keys and prunes expired sockets first', async () => {
  const { id } = await makeKey();
  await sql("INSERT INTO settings VALUES('live','true',1)");
  const stub = env.LIVE.get(env.LIVE.idFromName('p1'));
  await runInDurableObject<LiveProject, void>(stub, async (project, state) => {
    const sockets = Array.from({ length: 500 }, (_, i) => ({
      deserializeAttachment: () => ({ keyId: String(i), expiresAt: Date.now() + 60_000 }),
      close: vi.fn(),
    }));
    const all = vi.spyOn(state, 'getWebSockets').mockImplementation(() => sockets as unknown as WebSocket[]);
    const request = new Request('https://live/connect', { headers: { Upgrade: 'websocket', 'X-Lawh-Key-Id': id, 'X-Lawh-Project': 'p1' } });
    try {
      expect((await project.fetch(request)).status).toBe(429);
      sockets[0]!.deserializeAttachment = () => ({ keyId: 'expired', expiresAt: 1 });
      const response = await project.fetch(request);
      expect(response.status).toBe(101);
      expect(sockets[0]!.close).toHaveBeenCalled();
      response.webSocket!.accept();
      response.webSocket!.close();
    } finally { all.mockRestore(); }
  });
});
