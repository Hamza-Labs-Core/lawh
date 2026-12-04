import type { AppEnv } from '../shared/env';
import { errorResponse } from '../shared/errors';
import { origins } from '../shared/origin';
import { renderLandingHtml, renderLlms, renderRobots, renderSitemap, type SiteMeta } from '../shared/publicSiteHtml';

const FALLBACK_META: SiteMeta = {
  version: '1.8.0',
  style: '/site/style.css',
  theme: '/site/theme.js',
  app: '/site/app.js',
};

const SITE_ASSET = /^\/site\/(?:style|theme|app)-[a-f0-9]{8}\.(?:css|js)$/;
const INDEXABLE_TAGS = new WeakMap<Response, string>();

const markIndexable = (response: Response, robots = 'index, follow'): Response => {
  INDEXABLE_TAGS.set(response, robots);
  return response;
};

/** Returns the indexable X-Robots-Tag only for responses explicitly constructed by `servePublicSite`. */
export const publicRobotsTag = (response?: Response): string | null =>
  response ? (INDEXABLE_TAGS.get(response) ?? null) : null;

let cachedMeta: SiteMeta | null = null;

async function readMeta(env: AppEnv, url: URL): Promise<SiteMeta> {
  if (cachedMeta) return cachedMeta;
  try {
    const response = await env.ASSETS.fetch(new Request(new URL('/site/meta.json', url), { method: 'GET' }));
    if (response.ok) {
      const parsed = (await response.json()) as Partial<SiteMeta>;
      if (parsed.version && parsed.style && parsed.theme && parsed.app) {
        cachedMeta = { version: parsed.version, style: parsed.style, theme: parsed.theme, app: parsed.app };
        return cachedMeta;
      }
    }
  } catch { /* fall back */ }
  return FALLBACK_META;
}

export const isPublicSiteAsset = (pathname: string): boolean => SITE_ASSET.test(pathname);

export const isPublicSitePath = (pathname: string): boolean =>
  pathname === '/ar' || pathname === '/ar/' || pathname === '/robots.txt' || pathname === '/sitemap.xml' || pathname === '/llms.txt' || pathname === '/og.png' || isPublicSiteAsset(pathname);

/** Serves the opt-in public SEO site routes. Caller must verify `instance` and `public_site` are both ON. */
export async function servePublicSite(request: Request, env: AppEnv, url: URL): Promise<Response | null> {
  const { pathname } = url;
  const origin = origins(env).app;
  const head = request.method === 'HEAD';

  if (pathname === '/ar') {
    return markIndexable(new Response(null, {
      status: 301,
      headers: { Location: `${origin}/ar/`, 'Cache-Control': 'public, max-age=3600' },
    }));
  }

  if (pathname === '/' || pathname === '/ar/') {
    const meta = await readMeta(env, url);
    const html = renderLandingHtml(pathname === '/ar/' ? 'ar' : 'en', origin, meta);
    const headers: Record<string, string> = {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': pathname === '/' ? 'private, no-cache' : 'public, max-age=300',
    };
    if (pathname === '/') headers.Vary = 'Cookie';
    return markIndexable(new Response(head ? null : html, { headers }), 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
  }

  if (pathname === '/robots.txt') {
    return markIndexable(new Response(head ? null : renderRobots(origin), {
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    }));
  }

  if (pathname === '/sitemap.xml') {
    return markIndexable(new Response(head ? null : renderSitemap(origin), {
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    }));
  }

  if (pathname === '/llms.txt') {
    const meta = await readMeta(env, url);
    return markIndexable(new Response(head ? null : renderLlms(origin, meta.version), {
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    }));
  }

  if (pathname === '/og.png') {
    const response = await env.ASSETS.fetch(new Request(new URL('/og.png', url), { method: request.method }));
    if (!response.ok) return errorResponse('not_found', 'Not found.');
    return markIndexable(new Response(response.body, {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' },
    }));
  }

  if (isPublicSiteAsset(pathname)) {
    const response = await env.ASSETS.fetch(new Request(new URL(pathname, url), { method: request.method }));
    if (!response.ok) return errorResponse('not_found', 'Not found.');
    const contentType = pathname.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8';
    return markIndexable(new Response(response.body, {
      headers: { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=31536000, immutable' },
    }));
  }

  return null;
}
