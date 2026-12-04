import AxeBuilder from '@axe-core/playwright';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderLandingHtml } from '../src/shared/publicSiteHtml';
import { APP, enterOwner, test } from './people';

const uiDir = fileURLToPath(new URL('../.build/ui', import.meta.url));
const meta = JSON.parse(readFileSync(join(uiDir, 'site/meta.json'), 'utf8')) as { version: string; style: string; theme: string; app: string };

const STRICT_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-src http://127.0.0.1:8797; manifest-src 'self'; worker-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/** Routes the real built public site & strict Worker CSP on one isolated context without mutating shared E2E D1 state. */
async function mountPublicSite(context: BrowserContext): Promise<void> {
  await context.route(`${APP}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/' || url.pathname === '/ar/') {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        headers: { 'Content-Security-Policy': STRICT_CSP, 'X-Robots-Tag': 'index, follow' },
        body: renderLandingHtml(url.pathname === '/ar/' ? 'ar' : 'en', APP, meta),
      });
      return;
    }
    if (url.pathname === meta.style || url.pathname === meta.theme || url.pathname === meta.app) {
      await route.fulfill({
        status: 200,
        contentType: url.pathname.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8',
        body: readFileSync(join(uiDir, url.pathname.slice(1))),
      });
      return;
    }
    await route.continue();
  });
}

test('owner toggles the public landing page setting in Settings without affecting other copies by default', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterOwner(page.context());
  let publicSite = false;
  const sent: boolean[] = [];
  await page.route('**/app-api/settings', (route) =>
    route.fulfill({ json: { retention: null, webhooks: false, webhookHosts: [], teams: true, live: true, publicSite } }),
  );
  await page.route('**/app-api/switches/public-site', (route) => {
    publicSite = (route.request().postDataJSON() as { on: boolean }).on;
    sent.push(publicSite);
    return route.fulfill({ json: { publicSite } });
  });

  await page.goto(`${APP}/settings/data`);
  const card = page.locator('.card').filter({ hasText: 'Public landing page' });
  await expect(card).toContainText('Public landing page is off.');
  await expect(card.getByRole('link', { name: 'Preview public landing page' })).toHaveCount(0);

  await card.getByRole('button', { name: 'Turn public landing page on' }).click();
  await expect(card).toContainText('Public landing page is on.');
  await expect(card.getByRole('link', { name: 'Preview public landing page' })).toHaveAttribute('href', '/?public=1');

  await card.getByRole('button', { name: 'Turn public landing page off' }).click();
  await expect(card).toContainText('Public landing page is off.');
  expect(sent).toEqual([true, false]);
});

test('public landing page has top-bar Sign in and Another device buttons, interactive demo under strict CSP, and Arabic RTL route', async ({ browser }) => {
  const visitorCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await mountPublicSite(visitorCtx);
  const visitor = await visitorCtx.newPage();
  const errors: string[] = [];
  visitor.on('pageerror', (err) => errors.push(err.message));
  visitor.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });

  try {
    await visitor.goto(`${APP}/`);
    await expect(visitor.getByRole('heading', { level: 1, name: /Host your own private AI artifact vault/ })).toBeVisible();

    const header = visitor.locator('header');
    await expect(header.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    await expect(header.getByRole('link', { name: 'Another device' })).toHaveAttribute('href', '/device');

    // Interactive preview works cleanly under strict CSP (bookmark jump + record decision).
    await visitor.getByRole('button', { name: /Jump to: Estimated monthly cost/ }).click();
    await expect(visitor.locator('#demo-cost-card')).toHaveAttribute('data-highlight', 'true');
    await visitor.getByRole('button', { name: 'Record decision' }).click();
    await expect(visitor.locator('#demo-status')).toHaveText('Decided');
    await expect(visitor.locator('#demo-live')).toBeVisible();

    // Arabic route renders server-side RTL.
    await header.getByRole('link', { name: 'العربية' }).click();
    await expect(visitor).toHaveURL(`${APP}/ar/`);
    await expect(visitor.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(visitor.getByRole('heading', { level: 1 })).toContainText('استضف خزنة مخرجات الذكاء الاصطناعي الخاصة بك');

    // Public EN and AR pages must produce zero console or CSP errors.
    expect(errors).toEqual([]);

    // Top-bar Sign in goes to real /sign-in (passkey screen), and Another device goes to real /device.
    await visitor.goto(`${APP}/`);
    await visitor.locator('header').getByRole('link', { name: 'Sign in' }).click();
    await expect(visitor).toHaveURL(`${APP}/sign-in`);
    await expect(visitor.getByRole('button', { name: 'Sign in with a passkey' })).toBeVisible();

    await visitor.goto(`${APP}/`);
    await visitor.locator('header').getByRole('link', { name: 'Another device' }).click();
    await expect(visitor).toHaveURL(`${APP}/device`);
    await expect(visitor.getByRole('heading', { name: 'Approve from another device' })).toBeVisible();
  } finally {
    await visitorCtx.close();
  }
});

for (const route of ['/', '/ar/'] as const) for (const mode of ['dark', 'light'] as const) for (const width of [390, 1280]) {
  test(`public landing page fits and passes WCAG 2.2 AA (${route}, ${mode}, ${width})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 800 } });
    await mountPublicSite(context);
    const page: Page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.addInitScript((m) => { try { localStorage.setItem('lawh-mode', m); } catch {} }, mode);
    try {
      await page.goto(`${APP}${route}`);
      await expect(page.locator('h1')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      for (const target of await page.locator('button:visible, a:visible, summary:visible').all()) {
        if ((await target.getAttribute('class'))?.includes('skip-link')) continue;
        const box = (await target.boundingBox())!;
        expect(Math.min(box.width, box.height), (await target.textContent())?.trim()).toBeGreaterThanOrEqual(44);
      }
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' ')}`)).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
