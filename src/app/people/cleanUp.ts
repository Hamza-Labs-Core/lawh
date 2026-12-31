import type { AppEnv } from '../../shared/env';

const THIRTY_DAYS = 30 * 86_400_000;

/** Hourly: what is over. Unused invites stay in their team's list for 30 days, then are canceled automatically. */
export async function cleanUpPeople(env: AppEnv, now = Date.now()): Promise<void> {
  const inviteCutoff = now - THIRTY_DAYS;
  const tables = ['auth_challenges', 'device_approvals', 'agent_connects', 'project_requests', 'sessions', 'access_links', 'page_shares'];
  const deletes = tables.map((table) => {
    const filter = table === 'access_links' ? " AND (used_at IS NOT NULL OR kind <> 'invite')" : table === 'page_shares' ? ' AND expires_at IS NOT NULL' : '';
    return env.DB.prepare(`DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE expires_at < ?${filter} LIMIT 500)`).bind(now);
  });
  for (let round = 0; round < 8; round++) {
    const results = await env.DB.batch(deletes);
    if (results.every((result) => result.meta.changes < 500)) break;
  }
  await env.DB.prepare("UPDATE members SET removed_at = ? WHERE id IN (SELECT id FROM members WHERE role = 'member' AND joined_at IS NULL AND removed_at IS NULL AND created_at < ? LIMIT 500)").bind(now, inviteCutoff).run();
}
