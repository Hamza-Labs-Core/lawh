// Cloudflare v4 REST API client for Lawh self-hosting commands.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DEFAULT_API_BASE = 'https://api.cloudflare.com/client/v4';

export class CloudflareApiError extends Error {
  constructor(message, { status = 500, code = 0, errors = [] } = {}) {
    super(message);
    this.name = 'CloudflareApiError';
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

export const isNotFoundError = (err) => err instanceof CloudflareApiError && err.status === 404;

export const isSecretsStoreUnavailable = (err) => {
  if (!(err instanceof CloudflareApiError)) return false;
  if (err.status === 403 || err.status === 404 || err.status === 409 || err.status === 429) return true;
  const text = [
    err.message,
    ...(Array.isArray(err.errors) ? err.errors.map((e) => `${e?.code ?? ''} ${e?.message ?? ''}`) : []),
  ].join(' ');
  return /limit|quota|maximum|exceeded|too many|access|entitlement|not enabled|not available|permission|already exists/i.test(text);
};

export class MissingCloudflareTokenError extends Error {
  constructor(message, { expired = false } = {}) {
    super(message);
    this.name = 'MissingCloudflareTokenError';
    this.expired = expired;
  }
}

function isDir(p) {
  try { return statSync(p).isDirectory(); } catch { return false; }
}

/** Reads CLOUDFLARE_API_TOKEN or Wrangler's saved OAuth token (matching Wrangler 4.164's single config directory & expiry threshold). */
export function readCloudflareToken(env = process.env, homeDir = homedir(), { now = Date.now(), platform = process.platform } = {}) {
  if (env.CLOUDFLARE_API_TOKEN && env.CLOUDFLARE_API_TOKEN.trim()) {
    return env.CLOUDFLARE_API_TOKEN.trim();
  }
  const legacyDir = join(homeDir, '.wrangler');
  let configFile;
  if (isDir(legacyDir)) {
    // Matches Wrangler's getGlobalConfigPath(): when legacy ~/.wrangler exists, Wrangler uses it exclusively.
    configFile = join(legacyDir, 'config/default.toml');
  } else if (env.XDG_CONFIG_HOME) {
    configFile = join(env.XDG_CONFIG_HOME, '.wrangler/config/default.toml');
  } else if (platform === 'darwin') {
    configFile = join(homeDir, 'Library/Preferences/.wrangler/config/default.toml');
  } else {
    configFile = join(homeDir, '.config/.wrangler/config/default.toml');
  }
  let sawExpired = false;
  for (const file of [configFile]) {
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    const match = /^\s*oauth_token\s*=\s*"([^"]+)"/m.exec(text);
    if (!match?.[1]) continue;
    const expMatch = /^\s*expiration_time\s*=\s*"([^"]+)"/m.exec(text);
    if (expMatch?.[1]) {
      const expMs = Date.parse(expMatch[1]);
      // Matches Wrangler's isRefreshNeeded(): `new Date() >= new Date(accessToken.expiry)`.
      if (!Number.isFinite(expMs) || expMs <= now) {
        sawExpired = true;
        continue;
      }
    }
    return match[1];
  }
  if (sawExpired) {
    throw new MissingCloudflareTokenError('Cloudflare OAuth token has expired. Run `lawh login` (or `pnpm lawh login`) or set CLOUDFLARE_API_TOKEN.', { expired: true });
  }
  throw new MissingCloudflareTokenError('Not signed in to Cloudflare. Run `lawh login` (or `pnpm lawh login`) or set CLOUDFLARE_API_TOKEN.');
}

export const isAuthError = (err) => {
  if (!(err instanceof CloudflareApiError)) return false;
  if (err.status === 401 || err.code === 10000) return true;
  return Array.isArray(err.errors) && err.errors.some((e) => e?.code === 10000);
};

export function createCloudflareClient({
  apiBase = process.env.CLOUDFLARE_API_BASE_URL || DEFAULT_API_BASE,
  token,
  getToken,
  refreshToken,
  fetchImpl = fetch,
} = {}) {
  const url = new URL(apiBase);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new Error('Cloudflare API base must use HTTPS (HTTP is allowed only on loopback).');
  }
  const base = apiBase.replace(/\/+$/, '');

  async function resolveBearer() {
    if (typeof getToken !== 'function') return token;
    try {
      return getToken();
    } catch (err) {
      if (err instanceof MissingCloudflareTokenError && err.expired && typeof refreshToken === 'function') {
        const refreshed = await refreshToken();
        if (refreshed) return getToken();
      }
      throw err;
    }
  }

  async function req(method, path, { body, raw = false, withEnvelope = false } = {}) {
    let payload;
    if (body !== undefined) {
      payload = JSON.stringify(body);
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const bearer = await resolveBearer();
      const headers = { Authorization: `Bearer ${bearer}` };
      if (payload !== undefined) headers['Content-Type'] = 'application/json';
      try {
        const res = await fetchImpl(`${base}${path}`, { method, headers, body: payload, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
        if (raw) {
          if (!res.ok) {
            let msg = `Cloudflare API ${method} ${path} failed (${res.status})`;
            let errors = [];
            try {
              const parsed = await res.json();
              if (Array.isArray(parsed?.errors) && parsed.errors.length > 0) {
                errors = parsed.errors;
                msg = parsed.errors.map((e) => e.message).join('; ');
              }
            } catch { /* ignore */ }
            throw new CloudflareApiError(msg, { status: res.status, code: errors[0]?.code ?? 0, errors });
          }
          return Buffer.from(await res.arrayBuffer());
        }
        const text = await res.text();
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch { /* ignore */ }
        if (!res.ok || (parsed && parsed.success === false)) {
          const errors = Array.isArray(parsed?.errors) ? parsed.errors : [];
          const msg = errors.length > 0
            ? errors.map((e) => e.message).join('; ')
            : `Cloudflare API ${method} ${path} failed (${res.status})`;
          throw new CloudflareApiError(msg, { status: res.status, code: errors[0]?.code ?? 0, errors });
        }
        if (withEnvelope) return { result: parsed?.result ?? null, result_info: parsed?.result_info ?? null };
        return parsed?.result ?? null;
      } catch (err) {
        if (attempt === 0 && isAuthError(err) && typeof refreshToken === 'function') {
          const refreshed = await refreshToken();
          let nextBearer = null;
          if (typeof getToken === 'function') {
            try { nextBearer = getToken(); } catch { /* ignore */ }
          }
          if (refreshed || (nextBearer && nextBearer !== bearer)) continue;
        }
        throw err;
      }
    }
  }

  return {
    apiBase: base,
    listAccounts: () => req('GET', '/accounts'),
    getWorkersSubdomain: (accountId) => req('GET', `/accounts/${encodeURIComponent(accountId)}/workers/subdomain`),
    createWorkersSubdomain: (accountId, subdomain) =>
      req('PUT', `/accounts/${encodeURIComponent(accountId)}/workers/subdomain`, { body: { subdomain } }),

    // D1
    listDatabases: (accountId) => req('GET', `/accounts/${encodeURIComponent(accountId)}/d1/database`),
    createDatabase: (accountId, name) => req('POST', `/accounts/${encodeURIComponent(accountId)}/d1/database`, { body: { name } }),
    deleteDatabase: (accountId, dbId) => req('DELETE', `/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(dbId)}`),
    queryD1: (accountId, dbId, sql, params = []) =>
      req('POST', `/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(dbId)}/query`, { body: { sql, params } }),
    getD1Bookmark: (accountId, dbId) =>
      req('GET', `/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(dbId)}/time_travel/bookmark`),

    // R2
    listBuckets: (accountId) => req('GET', `/accounts/${encodeURIComponent(accountId)}/r2/buckets`),
    createBucket: (accountId, name) => req('POST', `/accounts/${encodeURIComponent(accountId)}/r2/buckets`, { body: { name } }),
    deleteBucket: (accountId, name) => req('DELETE', `/accounts/${encodeURIComponent(accountId)}/r2/buckets/${encodeURIComponent(name)}`),
    listR2Objects: async (accountId, bucket, cursor = '') => {
      const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
      const { result, result_info } = await req(
        'GET',
        `/accounts/${encodeURIComponent(accountId)}/r2/buckets/${encodeURIComponent(bucket)}/objects${qs}`,
        { withEnvelope: true },
      );
      const objects = Array.isArray(result) ? result : (result?.objects ?? []);
      const nextCursor = result_info?.cursor ?? result?.cursor ?? '';
      const truncated = Boolean(result_info?.is_truncated ?? result?.truncated ?? false);
      return { objects, cursor: nextCursor, truncated };
    },
    getR2Object: (accountId, bucket, key) =>
      req('GET', `/accounts/${encodeURIComponent(accountId)}/r2/buckets/${encodeURIComponent(bucket)}/objects/${encodeURIComponent(key)}`, { raw: true }),
    deleteR2Object: (accountId, bucket, key) =>
      req('DELETE', `/accounts/${encodeURIComponent(accountId)}/r2/buckets/${encodeURIComponent(bucket)}/objects/${encodeURIComponent(key)}`),

    // Queues
    listQueues: (accountId) => req('GET', `/accounts/${encodeURIComponent(accountId)}/queues`),
    createQueue: (accountId, name) => req('POST', `/accounts/${encodeURIComponent(accountId)}/queues`, { body: { queue_name: name } }),
    deleteQueue: (accountId, queueId) => req('DELETE', `/accounts/${encodeURIComponent(accountId)}/queues/${encodeURIComponent(queueId)}`),

    // Secrets Store
    listSecretStores: (accountId) => req('GET', `/accounts/${encodeURIComponent(accountId)}/secrets_store/stores`),
    createSecretStore: (accountId, name) => req('POST', `/accounts/${encodeURIComponent(accountId)}/secrets_store/stores`, { body: { name } }),
    listStoreSecrets: (accountId, storeId) => req('GET', `/accounts/${encodeURIComponent(accountId)}/secrets_store/stores/${encodeURIComponent(storeId)}/secrets`),
    createStoreSecret: (accountId, storeId, secret) =>
      req('POST', `/accounts/${encodeURIComponent(accountId)}/secrets_store/stores/${encodeURIComponent(storeId)}/secrets`, { body: [secret] }),
    deleteStoreSecret: (accountId, storeId, secretId) =>
      req('DELETE', `/accounts/${encodeURIComponent(accountId)}/secrets_store/stores/${encodeURIComponent(storeId)}/secrets/${encodeURIComponent(secretId)}`),
    deleteSecretStore: (accountId, storeId) =>
      req('DELETE', `/accounts/${encodeURIComponent(accountId)}/secrets_store/stores/${encodeURIComponent(storeId)}`),

    // Worker secrets fallback
    putWorkerSecret: (accountId, scriptName, name, text) =>
      req('PUT', `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/secrets`, {
        body: { name, text, type: 'secret_text' },
      }),

    // Workers versions, deployments, rollback, delete
    workerExists: async (accountId, scriptName) => {
      try {
        await req('GET', `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/deployments`);
        return true;
      } catch (err) {
        if (isNotFoundError(err)) return false;
        throw err;
      }
    },
    listWorkerDeployments: (accountId, scriptName) =>
      req('GET', `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/deployments`),
    listWorkerVersions: (accountId, scriptName) =>
      req('GET', `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/versions`),
    createWorkerVersion: (accountId, scriptName, metadata) =>
      req('POST', `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/versions`, { body: metadata }),
    createWorkerDeployment: (accountId, scriptName, versionId, message) =>
      req('POST', `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/deployments`, {
        body: {
          strategy: 'percentage',
          versions: [{ version_id: versionId, percentage: 100 }],
          annotations: { 'workers/message': message },
        },
      }),
    deleteWorker: (accountId, scriptName) =>
      req('DELETE', `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}`),
  };
}
