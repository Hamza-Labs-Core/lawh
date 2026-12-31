import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { APP, enter, test } from './people';

const frame = (page: import('@playwright/test').Page) => page.frameLocator('iframe.page-frame');

test('a manager creates a guest share link, an unauthenticated guest views the page and opens the image viewer, and revoking blocks access', async ({ page, browser, member, ask }) => {
  const asked = await ask([{ question: 'Internal question?' }], { level: 4, like: 'media', title: 'Shared launch brief' });
  await enter(page.context(), member);
  await page.goto(`${APP}${asked.path}`);
  await expect(frame(page).getByRole('heading', { name: 'Media' })).toBeVisible();

  // Manager opens Share dialog, creates a never-expiring link, and gets the /share#<token> URL.
  await page.getByRole('button', { name: 'Share' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share with a guest' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Expires').selectOption('never');
  await dialog.getByRole('button', { name: 'Create share link' }).click();
  const shareUrl = (await dialog.locator('.address').innerText()).trim();
  expect(shareUrl).toMatch(/^http:\/\/localhost:8797\/share#[A-Za-z0-9_-]{43}$/);
  await expect(dialog.locator('.rows li')).toHaveCount(1);
  await expect(dialog.locator('.rows li')).toContainText('No expiry');

  // Unauthenticated guest opens the link in a fresh browser context with no cookies.
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  const guestErrors: string[] = [];
  guest.on('pageerror', (err) => guestErrors.push(err.message));
  try {
    await guest.goto(shareUrl);
    await expect(guest.getByRole('heading', { name: 'Shared launch brief' })).toBeVisible();
    // Secret token stays in the URL hash so refreshes and bookmarks keep working (fragments are never sent to the server).
    expect(guest.url()).toBe(shareUrl);
    await guest.reload();
    await expect(guest.getByRole('heading', { name: 'Shared launch brief' })).toBeVisible();
    expect(guest.url()).toBe(shareUrl);
    // Guest sees read-only page inside sandboxed iframe, with clickable logo link, and no nav, comments, or decisions.
    await expect(guest.getByRole('link', { name: 'Lawh' })).toHaveAttribute('href', '/');
    await expect(guest.locator('nav')).toHaveCount(0);
    await expect(guest.getByText('Internal question?')).toHaveCount(0);
    await expect(guest.getByRole('button', { name: /Comments|Decisions|Versions/ })).toHaveCount(0);
    expect(await guest.locator('iframe.page-frame').evaluate((f: HTMLIFrameElement) => [f.getAttribute('sandbox'), f.referrerPolicy])).toEqual(['allow-scripts', 'no-referrer']);
    await expect(frame(guest).getByRole('heading', { name: 'Media' })).toBeVisible();
    await expect(frame(guest).locator('img').first()).toHaveAttribute('tabindex', '0');

    // Clicking an image opens Lawh's full-size dark viewer.
    await frame(guest).locator('#photo').click();
    const viewer = guest.locator('dialog.viewer[data-state=shown]');
    await expect(viewer).toBeVisible();
    await expect(viewer.locator('iframe.viewer-frame')).toBeVisible();
    await guest.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);

    // Theme and language toggles work for guests and update the iframe live.
    await expect(frame(guest).locator('html')).toHaveAttribute('data-lawh-mode', 'dark');
    await guest.getByRole('button', { name: 'Light' }).click();
    await expect(frame(guest).locator('html')).toHaveAttribute('data-lawh-mode', 'light');
    await guest.getByRole('button', { name: 'العربية' }).click();
    await expect(frame(guest).locator('html')).toHaveAttribute('data-lawh-lang', 'ar');
    await expect(guest.locator('.reader-title p')).toContainText('عرض مشترك');
    await guest.getByRole('button', { name: 'English' }).click();

    // Accessibility & layout check at desktop and phone widths.
    for (const width of [1280, 390]) {
      await guest.setViewportSize({ width, height: 800 });
      expect(await guest.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      for (const target of await guest.locator('button:visible, a:visible').all()) {
        const box = (await target.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      expect((await new AxeBuilder({ page: guest }).exclude('iframe').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    }

    // Manager revokes the link; reloading the URL shows the invalid-link notice.
    await dialog.getByRole('button', { name: 'Revoke' }).click();
    await expect(dialog.locator('.rows li')).toHaveCount(0);
    await guest.reload();
    await expect(guest.getByText('This share link doesn’t work. It may have expired or been revoked.')).toBeVisible();
    expect(guestErrors).toEqual([]);
  } finally {
    await guestContext.close();
  }
});

test('non-managers do not see the Share button', async ({ page, member, ask }) => {
  const asked = await ask([], { level: 3, title: 'Decider only page' });
  await enter(page.context(), member);
  await page.goto(`${APP}${asked.path}`);
  await expect(page.getByRole('heading', { name: 'Decider only page' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share' })).toHaveCount(0);
});
