import { beforeEach, describe, expect, it } from 'vitest';
import { seed } from './api/helpers';
import { api, call, code, enter, json, one } from './people/helpers';

beforeEach(async () => {
  await seed();
});

describe('public landing page setting & SEO routes', () => {
  it('stays off by default: / serves the private app shell with noindex and SEO endpoints return 404', async () => {
    const root = await call('GET', '/');
    expect(root.status).toBe(200);
    expect(root.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(await root.text()).toContain('<div id="app"></div>');

    for (const path of ['/ar', '/ar/', '/robots.txt', '/sitemap.xml', '/llms.txt', '/og.png']) {
      expect((await call('GET', path)).status, path).toBe(404);
      expect((await call('GET', path)).headers.get('X-Robots-Tag'), path).toBe('noindex, nofollow');
    }
  });

  it('only the owner can toggle public_site, and it is audited and reflected in GET /app-api/settings', async () => {
    const { cookie: owner } = await enter('o');
    const { cookie: mona } = await enter('m');

    expect(await code(await api('PUT', '/switches/public-site', { cookie: mona, body: { on: true } }))).toEqual([403, 'forbidden']);
    expect(await code(await api('PUT', '/switches/public-site', { cookie: owner, body: { on: 'yes' } }))).toEqual([422, 'invalid']);

    expect(await json(await api('PUT', '/switches/public-site', { cookie: owner, body: { on: true } }))).toEqual({ publicSite: true });
    expect((await json(await api('GET', '/settings', { cookie: owner }))).publicSite).toBe(true);
    expect(await one("SELECT action FROM audit WHERE action='public_site.on'")).toEqual({ action: 'public_site.on' });

    expect(await json(await api('PUT', '/switches/public-site', { cookie: owner, body: { on: false } }))).toEqual({ publicSite: false });
    expect((await json(await api('GET', '/settings', { cookie: owner }))).publicSite).toBe(false);
    expect(await one("SELECT action FROM audit WHERE action='public_site.off'")).toEqual({ action: 'public_site.off' });
  });

  it('when enabled: serves SSR EN/AR SEO pages, robots.txt, sitemap.xml, llms.txt, and og.png to visitors while keeping private routes noindex', async () => {
    const { cookie: owner } = await enter('o');
    expect((await api('PUT', '/switches/public-site', { cookie: owner, body: { on: true } })).status).toBe(200);

    // Signed-out GET / serves SSR English public landing page with full SEO & top-bar sign-in links.
    const en = await call('GET', '/');
    expect(en.status).toBe(200);
    expect(en.headers.get('Content-Type')).toContain('text/html');
    expect(en.headers.get('X-Robots-Tag')).toContain('index, follow');
    expect(en.headers.get('Vary')).toBe('Cookie');
    expect(en.headers.get('Content-Security-Policy')).toContain("script-src 'self'");
    expect(en.headers.get('Content-Security-Policy')).toContain("style-src 'self'");
    const enHtml = await en.text();
    expect(enHtml).toContain('<html lang="en" dir="ltr"');
    expect(enHtml).toContain('Host your own private AI artifact vault');
    expect(enHtml).toContain('<link rel="canonical" href="http://localhost:8787/">');
    expect(enHtml).toContain('<link rel="alternate" hreflang="ar" href="http://localhost:8787/ar/">');
    expect(enHtml).toContain('<meta property="og:image" content="http://localhost:8787/og.png">');
    expect(enHtml).toContain('application/ld+json');
    expect(enHtml).toContain('href="/sign-in"');
    expect(enHtml).toContain('href="/device"');
    expect(enHtml).not.toContain(' style="');
    expect(enHtml).not.toContain('optional owner toggle');
    expect(enHtml).not.toContain('X-Robots-Tag');
    expect(enHtml).toContain('https://lawh.example.com/p/garden-app/photo-storage');

    // Static site assets referenced in HTML load cleanly with immutable cache.
    const cssHref = /<link rel="stylesheet" href="(\/site\/style-[a-f0-9]{8}\.css)">/.exec(enHtml)?.[1];
    const themeHref = /<script src="(\/site\/theme-[a-f0-9]{8}\.js)"><\/script>/.exec(enHtml)?.[1];
    const appHref = /<script src="(\/site\/app-[a-f0-9]{8}\.js)" defer><\/script>/.exec(enHtml)?.[1];
    expect(cssHref).toBeTruthy();
    expect(themeHref).toBeTruthy();
    expect(appHref).toBeTruthy();
    for (const asset of [cssHref!, themeHref!, appHref!]) {
      const res = await call('GET', asset);
      expect(res.status, asset).toBe(200);
      expect(res.headers.get('Cache-Control'), asset).toBe('public, max-age=31536000, immutable');
      expect(res.headers.get('X-Robots-Tag'), asset).toBe('index, follow');
    }

    // /ar redirects permanently to /ar/, which serves Arabic RTL SSR HTML.
    const arRedirect = await call('GET', '/ar');
    expect(arRedirect.status).toBe(301);
    expect(arRedirect.headers.get('Location')).toBe('http://localhost:8787/ar/');

    const ar = await call('GET', '/ar/');
    expect(ar.status).toBe(200);
    expect(ar.headers.get('X-Robots-Tag')).toContain('index, follow');
    const arHtml = await ar.text();
    expect(arHtml).toContain('<html lang="ar" dir="rtl"');
    expect(arHtml).toContain('<link rel="canonical" href="http://localhost:8787/ar/">');
    expect(arHtml).toContain('استضف خزنة مخرجات الذكاء الاصطناعي الخاصة بك');

    // robots.txt uses default-deny + public allowlist without enumerating private routes.
    const robots = await call('GET', '/robots.txt');
    expect(robots.status).toBe(200);
    expect(robots.headers.get('X-Robots-Tag')).toBe('index, follow');
    const robotsTxt = await robots.text();
    expect(robotsTxt).toContain('Disallow: /');
    expect(robotsTxt).toContain('Allow: /$');
    expect(robotsTxt).toContain('Allow: /ar/$');
    expect(robotsTxt).not.toContain('/settings');
    expect(robotsTxt).not.toContain('/app-api/');
    expect(robotsTxt).not.toContain('/v1/');
    expect(robotsTxt).toContain('Sitemap: http://localhost:8787/sitemap.xml');

    const sitemap = await call('GET', '/sitemap.xml');
    expect(sitemap.status).toBe(200);
    expect(sitemap.headers.get('Content-Type')).toContain('application/xml');
    const sitemapXml = await sitemap.text();
    expect(sitemapXml).toContain('<loc>http://localhost:8787/</loc>');
    expect(sitemapXml).toContain('<loc>http://localhost:8787/ar/</loc>');

    const llms = await call('GET', '/llms.txt');
    expect(llms.status).toBe(200);
    const llmsTxt = await llms.text();
    expect(llmsTxt).toContain('Host Your Own Private AI Artifact Vault');
    expect(llmsTxt).not.toContain('/connect.md');
    expect(llmsTxt).not.toContain('localhost:8787/lawh.mjs');

    const og = await call('GET', '/og.png');
    expect(og.status).toBe(200);
    expect(og.headers.get('Content-Type')).toBe('image/png');
    expect(og.headers.get('X-Robots-Tag')).toBe('index, follow');
    const ogBytes = new Uint8Array(await og.arrayBuffer());
    expect(Array.from(ogBytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    // Signed-in cookie on / gets the private app shell (noindex), while /?public=1 previews the public site.
    const signedInRoot = await call('GET', '/', { headers: { Cookie: owner } });
    expect(signedInRoot.status).toBe(200);
    expect(signedInRoot.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(await signedInRoot.text()).toContain('<div id="app"></div>');

    const ownerPreview = await call('GET', '/?public=1', { headers: { Cookie: owner } });
    expect(ownerPreview.status).toBe(200);
    expect(await ownerPreview.text()).toContain('Host your own private AI artifact vault');

    // Private routes always stay noindex, nofollow.
    for (const path of ['/sign-in', '/device', '/decisions', '/settings', '/p/one/a']) {
      const res = await call('GET', path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('X-Robots-Tag'), path).toBe('noindex, nofollow');
      expect(await res.text(), path).toContain('<div id="app"></div>');
    }

    // Turning instance off immediately closes the public site and returns / to the private app shell.
    expect((await api('PUT', '/switches/instance', { cookie: owner, body: { on: false } })).status).toBe(204);
    const rootWhenOff = await call('GET', '/');
    expect(rootWhenOff.status).toBe(200);
    expect(rootWhenOff.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(await rootWhenOff.text()).toContain('<div id="app"></div>');
    expect(await code(await call('GET', '/ar/'))).toEqual([404, 'feature_off']);
    expect(await code(await call('GET', '/sitemap.xml'))).toEqual([404, 'feature_off']);
  });
});
