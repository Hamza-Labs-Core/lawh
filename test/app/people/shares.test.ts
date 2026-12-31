import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { PURGE_AFTER, purge } from '../../../src/app/housekeeping';
import { cleanUpPeople } from '../../../src/app/people/cleanUp';
import { readContentToken } from '../../../src/shared/contentToken';
import { json, makeKey, publish, seed as seedAgents } from '../api/helpers';
import { api, call, code, count, enter, one, sql } from './helpers';

const DAY = 86_400_000;
const PAGE = '/projects/one/pages/page';
const SHARES = `${PAGE}/shares`;

let agentToken: string;
let pageId: string;

beforeEach(async () => {
  await seedAgents();
  await sql('DELETE FROM team_members');
  ({ token: agentToken } = await makeKey());
  const pub = await json(await publish(
    agentToken,
    { 'index.html': '<h1>Guest page</h1><p>secret-free</p>' },
    {
      page: { title: 'Shared spec', summary: 'Internal summary', tags: ['private-tag'], status: 'in_review' },
      decisions: [{ key: 'k1', question: 'Internal question?', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }],
    },
  ));
  pageId = pub.id as string;
});

const member = async (level: number) => {
  const { cookie } = await enter('m');
  if (level > 0) await sql(`INSERT INTO team_members(team_id,member_id,level,set_by,set_at) VALUES('t1','m',${level},'o',1)`);
  return cookie;
};

const tokenFromUrl = (url: string): string => {
  const parsed = new URL(url);
  expect(parsed.pathname).toBe('/share');
  expect(parsed.hash.startsWith('#')).toBe(true);
  return parsed.hash.slice(1);
};

describe('guest share links', () => {
  it('creates, lists without leaking tokens, opens without auth, follows latest version, and revokes immediately', async () => {
    const { cookie: owner } = await enter('o');
    const res = await api('POST', SHARES, { cookie: owner, body: {} });
    expect(res.status).toBe(201);
    const created = await json(res) as { id: string; url: string; createdAt: number; expiresAt: number | null };
    expect(created.id).toMatch(/^shr_[0-9A-Z]{26}$/);
    expect(created.expiresAt).toBeGreaterThan(Date.now() + 6 * DAY);
    const token = tokenFromUrl(created.url);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // Listing active links never reveals the raw token or hash.
    const listed = await json(await api('GET', SHARES, { cookie: owner })) as { items: { id: string; expiresAt: number | null; createdBy: { id: string; name: string | null } }[] };
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]).toMatchObject({ id: created.id, expiresAt: created.expiresAt, createdBy: { id: 'o', name: 'Owner' } });
    expect(JSON.stringify(listed)).not.toContain(token);

    // Unauthenticated guest opens the share link and gets only title, lang, version, frame, viewer.
    const opened = await api('POST', '/share', { body: { token, mode: 'light', lang: 'ar' } });
    expect(opened.status).toBe(200);
    expect(opened.headers.get('Cache-Control')).toBe('no-store');
    const body = await json(opened) as { title: string; lang: string; version: number; frame: string; viewer: string };
    expect(Object.keys(body).sort()).toEqual(['frame', 'lang', 'title', 'version', 'viewer']);
    expect(body).toMatchObject({ title: 'Shared spec', lang: 'en', version: 1 });
    expect(JSON.stringify(body)).not.toContain('private-tag');
    expect(JSON.stringify(body)).not.toContain('Internal summary');
    expect(JSON.stringify(body)).not.toContain('Internal question');
    const frameUrl = new URL(body.frame);
    expect([frameUrl.origin, frameUrl.search]).toEqual([env.CONTENT_ORIGIN, '?mode=light&lang=ar']);
    const v1 = (await one<{ id: string }>(`SELECT id FROM page_versions WHERE page_id='${pageId}' AND n=1`))!.id;
    expect(await readContentToken(env.CONTENT_KEY as string, frameUrl.pathname.split('/')[1]!)).toBe(v1);
    expect(await readContentToken(env.CONTENT_KEY as string, new URL(body.viewer).pathname.split('/')[1]!)).toBe(v1);

    // Republishing updates what the share link serves to the latest version.
    await publish(agentToken, { 'index.html': '<h1>Version two</h1>' }, { baseVersion: 1, page: { title: 'Shared spec v2' } });
    const reopened = await json(await api('POST', '/share', { body: { token } })) as { title: string; version: number; frame: string };
    const v2 = (await one<{ id: string }>(`SELECT id FROM page_versions WHERE page_id='${pageId}' AND n=2`))!.id;
    expect(reopened).toMatchObject({ title: 'Shared spec v2', version: 2 });
    expect(await readContentToken(env.CONTENT_KEY as string, new URL(reopened.frame).pathname.split('/')[1]!)).toBe(v2);

    // Revoking immediately makes the share link return 404 and removes it from the active list.
    expect((await api('DELETE', `/shares/${created.id}`, { cookie: owner })).status).toBe(204);
    expect((await api('DELETE', `/shares/${created.id}`, { cookie: owner })).status).toBe(204);
    expect(await code(await api('POST', '/share', { body: { token } }))).toEqual([404, 'not_found']);
    expect((await json(await api('GET', SHARES, { cookie: owner }))).items).toEqual([]);
    expect((await env.DB.prepare("SELECT action FROM audit WHERE action LIKE 'page.share%' ORDER BY seq").all()).results)
      .toEqual([{ action: 'page.share' }, { action: 'page.share.revoke' }]);
  });

  it('supports 1, 7, 30 days and never-expiring links, and rejects invalid durations', async () => {
    const { cookie: owner } = await enter('o');
    const never = await json(await api('POST', SHARES, { cookie: owner, body: { days: null } })) as { id: string; url: string; expiresAt: number | null };
    expect(never.expiresAt).toBeNull();
    expect((await api('POST', '/share', { body: { token: tokenFromUrl(never.url) } })).status).toBe(200);

    for (const days of [1, 7, 30]) {
      const res = await api('POST', SHARES, { cookie: owner, body: { days } });
      expect(res.status, String(days)).toBe(201);
      const data = await json(res) as { createdAt: number; expiresAt: number };
      expect(data.expiresAt - data.createdAt).toBe(days * DAY);
    }

    for (const bad of [{ days: 0 }, { days: 2 }, { days: '7' }, { days: true }, { days: 7, extra: 1 }]) {
      expect(await code(await api('POST', SHARES, { cookie: owner, body: bad })), JSON.stringify(bad)).toEqual([422, 'invalid']);
    }
  });

  it('rejects bad, expired, deleted-page, and instance-off share opens with 404', async () => {
    const { cookie: owner } = await enter('o');
    const created = await json(await api('POST', SHARES, { cookie: owner, body: { days: 1 } })) as { id: string; url: string };
    const token = tokenFromUrl(created.url);

    // Malformed or unknown tokens always return 404.
    for (const bad of ['', 'short', 'x'.repeat(43), 123, null]) {
      expect(await code(await api('POST', '/share', { body: { token: bad } })), String(bad)).toEqual([404, 'not_found']);
    }

    // Deleted page makes existing share link return 404; restoring makes it work again.
    expect((await api('DELETE', PAGE, { cookie: owner })).status).toBe(204);
    expect(await code(await api('POST', '/share', { body: { token } }))).toEqual([404, 'not_found']);
    expect((await api('POST', `/deleted/${pageId}/restore`, { cookie: owner })).status).toBe(200);
    expect((await api('POST', '/share', { body: { token } })).status).toBe(200);

    // Instance kill switch closes both /share HTML and POST /app-api/share.
    expect((await api('PUT', '/switches/instance', { cookie: owner, body: { on: false } })).status).toBe(204);
    expect((await call('GET', '/share')).status).toBe(404);
    expect(await code(await api('POST', '/share', { body: { token } }))).toEqual([404, 'feature_off']);
    expect((await api('PUT', '/switches/instance', { cookie: owner, body: { on: true } })).status).toBe(204);
    expect((await call('GET', '/share')).status).toBe(200);

    // Expired link is hidden from list and returns 404 on open.
    await sql(`UPDATE page_shares SET expires_at = ${Date.now() - 1000} WHERE id = '${created.id}'`);
    expect((await json(await api('GET', SHARES, { cookie: owner }))).items).toEqual([]);
    expect(await code(await api('POST', '/share', { body: { token } }))).toEqual([404, 'not_found']);
  });

  it('enforces manager+ RBAC and rolls back on concurrent demotion', async () => {
    const { cookie: owner } = await enter('o');
    const created = await json(await api('POST', SHARES, { cookie: owner, body: { days: 7 } })) as { id: string };

    const level0 = await member(0);
    expect(await code(await api('GET', SHARES, { cookie: level0 }))).toEqual([404, 'not_found']);
    expect(await code(await api('POST', SHARES, { cookie: level0, body: { days: 7 } }))).toEqual([404, 'not_found']);
    expect(await code(await api('DELETE', `/shares/${created.id}`, { cookie: level0 }))).toEqual([404, 'not_found']);

    for (const lvl of [1, 2, 3]) {
      await sql('DELETE FROM team_members');
      await sql(`INSERT INTO team_members(team_id,member_id,level,set_by,set_at) VALUES('t1','m',${lvl},'o',1)`);
      expect(await code(await api('GET', SHARES, { cookie: level0 }))).toEqual([403, 'forbidden']);
      expect(await code(await api('POST', SHARES, { cookie: level0, body: { days: 7 } }))).toEqual([403, 'forbidden']);
      expect(await code(await api('DELETE', `/shares/${created.id}`, { cookie: level0 }))).toEqual([403, 'forbidden']);
    }

    // Level 4 manager can list, create, and revoke, and concurrent demotion rolls back cleanly.
    await sql(`UPDATE team_members SET level=4, set_by='o' WHERE member_id='m'`);
    expect((await api('GET', SHARES, { cookie: level0 })).status).toBe(200);
    const demoting = () => {
      let armed = true;
      return new Proxy(env.DB, {
        get(target, key) {
          if (key !== 'batch') {
            const value = Reflect.get(target, key) as unknown;
            return typeof value === 'function' ? (value as () => void).bind(target) : value;
          }
          return async (statements: D1PreparedStatement[]) => {
            if (armed) { armed = false; await sql("UPDATE team_members SET level=3, set_by='o' WHERE member_id='m'"); }
            return target.batch(statements);
          };
        },
      });
    };
    expect(await code(await api('POST', SHARES, { cookie: level0, body: { days: 7 } }, { DB: demoting() }))).toEqual([403, 'forbidden']);
    expect(await count('page_shares')).toBe(1);
    await sql("UPDATE team_members SET level=4, set_by='o' WHERE member_id='m'");
    expect(await code(await api('DELETE', `/shares/${created.id}`, { cookie: level0 }, { DB: demoting() }))).toEqual([403, 'forbidden']);
    expect((await one<{ revoked_at: number | null }>(`SELECT revoked_at FROM page_shares WHERE id='${created.id}'`))!.revoked_at).toBeNull();
  });

  it('caps active shares at 20 per page, and allows creating again after revoke or expiry', async () => {
    const { cookie: owner } = await enter('o');
    let firstId = '';
    for (let i = 0; i < 20; i++) {
      const res = await api('POST', SHARES, { cookie: owner, body: { days: 7 } });
      expect(res.status, `share ${i}`).toBe(201);
      if (i === 0) firstId = (await json(res)).id as string;
    }
    expect(await code(await api('POST', SHARES, { cookie: owner, body: { days: 7 } }))).toEqual([409, 'conflict']);

    expect((await api('DELETE', `/shares/${firstId}`, { cookie: owner })).status).toBe(204);
    expect((await api('POST', SHARES, { cookie: owner, body: { days: 7 } })).status).toBe(201);
  });

  it('cleans up expired shares and removes all shares when a deleted page is purged', async () => {
    const { cookie: owner } = await enter('o');
    const exp = await json(await api('POST', SHARES, { cookie: owner, body: { days: 1 } })) as { id: string };
    const keep = await json(await api('POST', SHARES, { cookie: owner, body: { days: null } })) as { id: string };
    expect(await count('page_shares')).toBe(2);

    await cleanUpPeople(env, Date.now() + 2 * DAY);
    expect(await count('page_shares', `id='${exp.id}'`)).toBe(0);
    expect(await count('page_shares', `id='${keep.id}'`)).toBe(1);

    expect((await api('DELETE', PAGE, { cookie: owner })).status).toBe(204);
    const now = Date.now();
    await sql(`UPDATE pages SET deleted_at=${now - PURGE_AFTER - 1000} WHERE id='${pageId}'`);
    await purge(env, now);
    expect(await count('page_shares')).toBe(0);
    expect(await count('pages', `id='${pageId}'`)).toBe(0);
  });
});
