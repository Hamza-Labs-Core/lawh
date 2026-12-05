import { DurableObject } from 'cloudflare:workers';
import type { AppEnv } from '../shared/env';
import { errorResponse } from '../shared/errors';
import { isOn } from '../shared/switches';

const MAX_CONNECTION_MS = 3_600_000;
const MAX_PER_PROJECT = 500;
const MAX_PER_KEY = 5;

interface SocketMeta {
  keyId: string;
  expiresAt: number;
}

/**
 * One Durable Object per project holding hibernatable WebSocket connections for live event pings.
 * Enforces 1-hour maximum connection lifetime and at most 5 active connections per key per project.
 * Carries only `{ seq }` numbers, ignores incoming client messages, and closes expired sockets on alarm or ping.
 */
export class LiveProject extends DurableObject<AppEnv> {
  private closeGeneration = 0;

  private readMeta(ws: WebSocket): SocketMeta {
    try {
      const att = ws.deserializeAttachment() as Partial<SocketMeta> | null;
      if (att && typeof att.keyId === 'string' && typeof att.expiresAt === 'number') {
        return { keyId: att.keyId, expiresAt: att.expiresAt };
      }
    } catch { /* fall back to tags */ }
    const tags = this.ctx.getTags(ws);
    const keyTag = tags.find((t) => t.startsWith('key:'))?.slice(4) ?? '';
    const expTag = Number(tags.find((t) => t.startsWith('exp:'))?.slice(4) ?? 0);
    return { keyId: keyTag, expiresAt: Number.isFinite(expTag) ? expTag : 0 };
  }

  private closeSocket(ws: WebSocket, code = 1000, reason = 'expired'): void {
    try { ws.close(code, reason); } catch { /* already closed */ }
  }

  private async rescheduleAlarm(now: number): Promise<void> {
    let soonest = Infinity;
    for (const ws of this.ctx.getWebSockets()) {
      const { expiresAt } = this.readMeta(ws);
      if (expiresAt <= now) {
        this.closeSocket(ws, 1000, 'expired');
      } else if (expiresAt < soonest) {
        soonest = expiresAt;
      }
    }
    if (Number.isFinite(soonest)) {
      await this.ctx.storage.setAlarm(soonest);
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();

    if (request.method === 'POST' && url.pathname === '/ping') {
      let body: unknown;
      try { body = await request.json(); } catch { return errorResponse('invalid', 'Invalid ping payload.'); }
      const seq = typeof body === 'object' && body !== null && 'seq' in body ? (body as { seq: unknown }).seq : null;
      if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) {
        return errorResponse('invalid', 'seq must be a positive integer.');
      }
      const message = JSON.stringify({ seq });
      for (const ws of this.ctx.getWebSockets()) {
        const { expiresAt } = this.readMeta(ws);
        if (expiresAt <= now) {
          this.closeSocket(ws, 1000, 'expired');
          continue;
        }
        try {
          ws.send(message);
        } catch {
          this.closeSocket(ws, 1011, 'send failed');
        }
      }
      return new Response(null, { status: 204 });
    }

    if (request.method === 'POST' && (url.pathname === '/close' || url.pathname === '/close-tag')) {
      const tag = url.pathname === '/close-tag' ? url.searchParams.get('tag') : undefined;
      if (tag === null || tag === '') return errorResponse('invalid', 'Missing socket tag.');
      this.closeGeneration++;
      for (const ws of this.ctx.getWebSockets()) {
        const tags = this.ctx.getTags(ws);
        // Connections accepted before subject tagging cannot be safely attributed.
        if (tag && tags.some((t) => t.startsWith('role:')) && !tags.includes(tag)) continue;
        this.closeSocket(ws, 1000, 'live_off');
      }
      if (!tag) await this.ctx.storage.deleteAlarm();
      return new Response(null, { status: 204 });
    }

    if (request.method === 'GET' && url.pathname === '/connect') {
      if ((request.headers.get('Upgrade') ?? '').toLowerCase() !== 'websocket') {
        return errorResponse('invalid', 'WebSocket upgrade required.');
      }
      // Recheck the live switch AND track closeGeneration across the external D1 await so `/close` interleaving during input-gate suspension can never accept a socket.
      const genBefore = this.closeGeneration;
      const keyId = request.headers.get('X-Lawh-Key-Id');
      const project = request.headers.get('X-Lawh-Project');
      if (!keyId || !project) return errorResponse('unauthorized', 'Missing ticket subject.');
      const session = request.headers.get('X-Lawh-Session');
      const subject = session
        ? this.env.DB.prepare(`SELECT s.expires_at, m.role, m.id AS member, NULL AS agent
            FROM sessions s JOIN members m ON m.id = s.member_id
            WHERE s.token_sha256 = ?1 AND m.removed_at IS NULL AND EXISTS (SELECT 1 FROM projects WHERE id = ?2)
            AND (m.role = 'owner' OR EXISTS (SELECT 1 FROM project_access WHERE member_id = m.id AND project_id = ?2 AND level >= 1))`).bind(session, project)
        : this.env.DB.prepare(`SELECT k.expires_at, m.role, m.id AS member, a.id AS agent
            FROM agent_keys k JOIN agents a ON a.id = k.agent_id JOIN members m ON m.id = a.member_id
            WHERE k.id = ?1 AND k.revoked_at IS NULL AND a.disabled_at IS NULL AND m.removed_at IS NULL
            AND EXISTS (SELECT 1 FROM projects WHERE id = ?2)
            AND ((m.role = 'owner' AND k.all_projects = 1) OR EXISTS (SELECT 1 FROM agent_key_projects WHERE key_id = k.id AND project_id = ?2))
            AND (m.role = 'owner' OR EXISTS (SELECT 1 FROM project_access WHERE member_id = m.id AND project_id = ?2 AND level = 4))`).bind(keyId, project);
      const [principal, instance, live, teams] = await Promise.all([
        subject.first<{ expires_at: number; role: string; member: string; agent: string | null }>(),
        isOn(this.env.DB, 'instance'), isOn(this.env.DB, 'live'), isOn(this.env.DB, 'teams'),
      ]);
      if (!instance || !live || this.closeGeneration !== genBefore || (principal && principal.role !== 'owner' && !teams)) {
        return errorResponse('feature_off', 'This feature is off.');
      }
      if (!principal || principal.expires_at <= Date.now()) return errorResponse('unauthorized', 'Invalid or expired ticket subject.');
      const expiresAt = Math.min(principal.expires_at, now + MAX_CONNECTION_MS);

      // Enforce at most 5 active connections per key in one project, pruning any expired ones first.
      const existing = this.ctx.getWebSockets();
      let active = 0, total = 0;
      for (const ws of existing) {
        const meta = this.readMeta(ws);
        if (meta.expiresAt <= now) {
          this.closeSocket(ws, 1000, 'expired');
        } else {
          total++;
          if (meta.keyId === keyId) active++;
        }
      }
      if (total >= MAX_PER_PROJECT) return errorResponse('rate_limited', 'Too many live connections in this project.');
      if (active >= MAX_PER_KEY) {
        return errorResponse('rate_limited', `At most ${MAX_PER_KEY} live connections per key in one project.`);
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
      const tags = [session ? keyId : `key:${keyId}`, `role:${principal.role}`, `member:${principal.member}`];
      if (principal.agent) tags.push(`agent:${principal.agent}`);
      this.ctx.acceptWebSocket(server, tags);
      server.serializeAttachment({ keyId, expiresAt } satisfies SocketMeta);
      await this.rescheduleAlarm(now);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response(null, { status: 404 });
  }

  override webSocketMessage(_ws: WebSocket, _message: string | ArrayBuffer): void {
    // Incoming messages from clients are strictly ignored per docs/spec/security.md §7.
  }

  override webSocketClose(ws: WebSocket, code: number, reason: string): void {
    this.closeSocket(ws, code || 1000, reason || '');
  }

  override webSocketError(ws: WebSocket): void {
    this.closeSocket(ws, 1011, 'error');
  }

  override async alarm(): Promise<void> {
    await this.rescheduleAlarm(Date.now());
  }
}
