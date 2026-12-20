import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { APP, db, enter, enterOwner, joinAsked, leave, makeMember, OPTIONS, test } from './people';

const sha256 = (data: string) => createHash('sha256').update(data).digest('hex');

async function cleanProjectPublishArtifacts(projectId: string): Promise<void> {
  await db(
    `DELETE FROM upload_blobs WHERE upload_id IN (SELECT id FROM uploads WHERE project_id='${projectId}')`,
    `DELETE FROM uploads WHERE project_id='${projectId}'`,
    `DELETE FROM project_blobs WHERE project_id='${projectId}'`,
  );
}

/** Publishes a new version of an asked page through the real /v1 API so LiveProject notifies open browsers. */
async function publishVersion(
  ownerPage: import('@playwright/test').Page,
  asked: { slug: string },
  {
    baseVersion,
    html,
    title,
    status,
    decisions,
  }: {
    baseVersion: number;
    html: string;
    title?: string;
    status?: 'draft' | 'in_review' | 'archived';
    decisions?: { key: string; question: string; options: { id: string; label: string; detail?: string; cost?: string }[] }[];
  },
): Promise<void> {
  const secret = randomBytes(32).toString('base64url');
  const agentName = `live-bot-${randomBytes(4).toString('hex')}`;
  const keyRes = await ownerPage.request.post(`${APP}/app-api/agent-keys`, {
    headers: { Origin: APP, 'Sec-Fetch-Site': 'same-origin' },
    data: {
      agent: agentName,
      secretSha256: sha256(secret),
      scopes: ['pages:read', 'pages:write', 'decisions:read', 'comments:read', 'comments:write'],
      projects: 'all',
      days: 7,
    },
  });
  expect(keyRes.status()).toBe(201);
  const { id: keyId } = await keyRes.json() as { id: string };
  const token = `lawh_${keyId}_${secret}`;

  const hash = sha256(html);
  const bytes = Buffer.byteLength(html, 'utf8');
  const startRes = await ownerPage.request.post(`${APP}/v1/projects/${asked.slug}/pages/page/versions`, {
    headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': randomUUID() },
    data: {
      baseVersion,
      entry: 'index.html',
      page: { ...(title && { title }), ...(status && { status }) },
      files: [{ path: 'index.html', sha256: hash, bytes }],
      ...(decisions ? { decisions } : {}),
    },
  });
  expect(startRes.status()).toBe(201);
  const { uploadId, missing } = await startRes.json() as { uploadId: string; missing: string[] };
  if (missing.includes(hash)) {
    const putRes = await ownerPage.request.put(`${APP}/v1/uploads/${uploadId}/blobs/${hash}`, {
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
      data: Buffer.from(html, 'utf8'),
    });
    expect(putRes.status()).toBe(204);
  }
  const commitRes = await ownerPage.request.post(`${APP}/v1/uploads/${uploadId}/commit`, {
    headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': randomUUID() },
  });
  expect(commitRes.status()).toBe(200);
  await db(`UPDATE agent_keys SET revoked_at=${Date.now()} WHERE id='${keyId}'`);
}

test('page decisions and new versions update live over WebSockets without reloading or losing draft notes', async ({ page, browser, member, ask }) => {
  const other = await makeMember('Rami');
  const ownerCtx = await browser.newContext();
  const otherCtx = await browser.newContext();
  let projectId = '';
  try {
    const asked = await ask([{ question: 'Initial question?' }]);
    projectId = asked.project;
    await joinAsked(asked, other);
    await enterOwner(ownerCtx);
    await enter(otherCtx, other);
    const ownerPage = await ownerCtx.newPage();
    const otherPage = await otherCtx.newPage();

    await page.setViewportSize({ width: 1280, height: 800 });
    await enter(page.context(), member);
    const wsConnected = new Promise<void>((resolve) => {
      page.on('websocket', (ws) => {
        if (ws.url().includes('/app-api/live?ticket=')) resolve();
      });
    });

    await page.goto(`${APP}${asked.path}`);
    await expect(page.getByRole('heading', { name: 'Initial question?', exact: true })).toBeVisible();
    await wsConnected;
    // Give the WebSocket handshake a beat to finish attaching in LiveProject.
    await page.waitForTimeout(150);

    // Type draft notes before an external update arrives.
    const notes = page.locator('.decision textarea');
    await notes.fill('Keep my draft notes');

    // Another person posts a comment on the page -> arrives live WITHOUT reloading the iframe.
    await page.frameLocator('.page-frame').locator('body').evaluate((el) => { el.dataset.noReload = 'kept'; });
    const commentRes = await otherPage.request.post(`${APP}/app-api/projects/${asked.slug}/pages/page/comments`, {
      headers: { Origin: APP, 'Sec-Fetch-Site': 'same-origin' },
      data: { id: `cmt_${randomBytes(13).toString('hex').toUpperCase()}`, versionN: 1, body: 'Live comment from Rami' },
    });
    expect(commentRes.status()).toBe(200);
    await expect(page.locator('.reader-bar').getByRole('button', { name: 'Comments 1' })).toBeVisible({ timeout: 5_000 });
    expect(await page.frameLocator('.page-frame').locator('body').evaluate((el) => el.dataset.noReload)).toBe('kept');

    // Agent republishes v2 with updated HTML AND reworded decision -> both update live, draft notes preserved!
    await publishVersion(ownerPage, asked, {
      baseVersion: 1,
      html: '<!doctype html><html><body><h1>Version two content</h1></body></html>',
      decisions: [{ key: 'k0', question: 'Updated live question?', options: OPTIONS }],
    });

    await expect(page.getByRole('heading', { name: 'Updated live question?', exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('.decision textarea')).toHaveValue('Keep my draft notes');
    await expect(page.frameLocator('.page-frame').getByRole('heading', { name: 'Version two content' })).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('.reader-bar').getByRole('button', { name: 'Version 2' })).toBeVisible();
  } finally {
    if (projectId) await cleanProjectPublishArtifacts(projectId);
    await ownerCtx.close();
    await otherCtx.close();
    await leave(other);
  }
});

test('decisions inbox updates live when a new decision is published and keeps answered cards visible', async ({ page, browser, member, ask }) => {
  const ownerCtx = await browser.newContext();
  let projectId = '';
  try {
    const asked = await ask([{ question: 'First live ask?' }]);
    projectId = asked.project;
    await enterOwner(ownerCtx);
    const ownerPage = await ownerCtx.newPage();

    await page.setViewportSize({ width: 1280, height: 800 });
    await enter(page.context(), member);
    const wsConnected = new Promise<void>((resolve) => {
      page.on('websocket', (ws) => {
        if (ws.url().includes('/app-api/live?ticket=')) resolve();
      });
    });

    await page.goto(`${APP}/decisions`);
    await expect(page.getByRole('heading', { name: 'First live ask?', exact: true })).toBeVisible();
    await wsConnected;
    await page.waitForTimeout(150);

    // Record an answer while live is on -> "Recorded." stays visible even after the live ping echoes back!
    const firstCard = page.locator('.decision').filter({ has: page.getByRole('heading', { name: 'First live ask?', exact: true }) });
    await firstCard.getByText('Object storage').click();
    await firstCard.getByRole('button', { name: 'Record decision' }).click();
    await expect(firstCard.getByText('Recorded.')).toBeVisible();

    // Agent adds a second question and puts the page back in review -> appears live in the Decisions inbox!
    await publishVersion(ownerPage, asked, {
      baseVersion: 1,
      html: '<!doctype html><html><body><h1>V2</h1></body></html>',
      status: 'in_review',
      decisions: [
        { key: 'k0', question: 'First live ask?', options: OPTIONS },
        { key: 'k1', question: 'Brand new live ask?', options: OPTIONS },
      ],
    });

    await expect(page.getByRole('heading', { name: 'Brand new live ask?', exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(firstCard.getByText('Recorded.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Decisions 1' })).toBeVisible();

    // "Open page" button on the Decisions card jumps directly to the page.
    await page.getByRole('link', { name: 'Open page' }).first().click();
    await expect(page).toHaveURL(`${APP}${asked.path}`);
  } finally {
    if (projectId) await cleanProjectPublishArtifacts(projectId);
    await ownerCtx.close();
  }
});
