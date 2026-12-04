import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script
import { defaultConfig, generateAppWranglerConfig, generateContentWranglerConfig, oidcVars, readConfig, validateIssuer } from '../../scripts/cli/config.mjs';
// @ts-expect-error plain ESM script
import { parseJsonc } from '../../scripts/local/jsonc.mjs';

const SUB = 'acme';
const APP = `https://lawh-app.${SUB}.workers.dev`, CONTENT = `https://lawh-content.${SUB}.workers.dev`;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function configWith(oidc: Record<string, unknown> | undefined, backend = 'secrets_store') {
  const cfg = defaultConfig();
  cfg.hosts = { mode: 'workers.dev', app: APP, content: CONTENT };
  cfg.resources.accountId = 'acct';
  cfg.resources.secretsStore.id = 'store';
  cfg.secrets.backend = backend;
  if (oidc) cfg.oidc = { ...cfg.oidc, ...oidc };
  return cfg;
}
const app = (cfg: unknown) => parseJsonc(generateAppWranglerConfig(cfg));

describe('OpenID Connect settings in lawh.config.json', () => {
  it('are off by default: no vars and no secret binding', () => {
    const generated = app(configWith(undefined));
    expect(generated.vars).toEqual({ APP_ORIGIN: APP, CONTENT_ORIGIN: CONTENT });
    expect(generated.secrets_store_secrets.map((s: { binding: string }) => s.binding)).toEqual(['PEPPER', 'CONTENT_KEY', 'WEBHOOK_KEY', 'LIVE_KEY']);
    expect(oidcVars(configWith({ issuer: '  ', clientId: 'x' }))).toEqual({});
  });

  it('become the Worker vars, and a client secret binding only when asked for', () => {
    const on = { issuer: 'https://auth.example.com', clientId: 'lawh', label: { en: 'Example', ar: 'مثال' } };
    expect(app(configWith(on)).vars).toMatchObject({ OIDC_ISSUER: 'https://auth.example.com', OIDC_CLIENT_ID: 'lawh', OIDC_LABEL_EN: 'Example', OIDC_LABEL_AR: 'مثال' });
    expect(app(configWith(on)).secrets_store_secrets).toHaveLength(4);
    expect(app(configWith({ ...on, clientSecret: true })).secrets_store_secrets.at(-1)).toEqual({ binding: 'OIDC_CLIENT_SECRET', store_id: 'store', secret_name: 'LAWH_OIDC_CLIENT_SECRET' });
    // With Worker secrets the owner puts OIDC_CLIENT_SECRET with Wrangler; nothing is generated.
    expect(app(configWith({ ...on, clientSecret: true }, 'worker_secrets')).secrets_store_secrets).toBeUndefined();
    // The content Worker never gets them.
    expect(parseJsonc(generateContentWranglerConfig(configWith({ ...on, clientSecret: true }))).vars).toEqual({ APP_ORIGIN: APP, CONTENT_ORIGIN: CONTENT });
    expect(oidcVars(configWith({ issuer: 'https://auth.example.com/realms/x', clientId: 'c' }))).toEqual({ OIDC_ISSUER: 'https://auth.example.com/realms/x', OIDC_CLIENT_ID: 'c' });
  });

  it('refuse what the Worker would refuse', () => {
    for (const bad of ['http://auth.example.com', 'https://auth.example.com?x=1', 'https://Auth.example.com', 'https://auth.example.com/a/../b', 'auth.example.com', 'https://u@auth.example.com']) {
      expect(() => validateIssuer(bad), bad).toThrow();
    }
    expect(() => oidcVars(configWith({ issuer: 'https://auth.example.com', clientId: '' }))).toThrow(/clientId/);
    expect(() => oidcVars(configWith({ issuer: 'https://auth.example.com', clientId: 'a b' }))).toThrow(/clientId/);
    expect(() => app(configWith({ issuer: 'https://auth.example.com#x', clientId: 'c' }))).toThrow(/issuer/);
  });

  it('are read from an older config without the block, and merged with defaults', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lawh-oidc-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'lawh.config.json'), JSON.stringify({ hosts: { app: 'https://a.example.com', content: 'https://c.example.com' } }));
    expect(readConfig(dir).oidc).toEqual({ issuer: '', clientId: '', label: { en: '', ar: '' }, clientSecret: false });
    writeFileSync(join(dir, 'lawh.config.json'), JSON.stringify({ oidc: { issuer: 'https://auth.example.com', clientId: 'lawh', label: { en: 'Example' } } }));
    expect(readConfig(dir).oidc).toEqual({ issuer: 'https://auth.example.com', clientId: 'lawh', label: { en: 'Example', ar: '' }, clientSecret: false });
  });
});
