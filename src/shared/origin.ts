/** Checks a configured origin: exact, https (or local http), nothing after the host. It goes into CSP headers. */
function checked(value: string): string {
  const url = new URL(value);
  const local = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  // The URL parser lets quotes and semicolons through in a host name.
  if (url.origin !== value || !/^[a-z0-9.-]+$/.test(url.hostname) || (url.protocol !== 'https:' && !local)) throw new Error('An origin is not valid');
  return value;
}

/**
 * Checks a configured OpenID Connect issuer: https (or local http), an exact origin with an optional plain path, and
 * nothing else (no query, fragment, user, default port or dot segments). It is compared with the provider's own claim.
 */
export function checkedIssuer(value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('The OpenID Connect issuer is not valid'); }
  const local = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  const exact = value === url.origin + url.pathname || (url.pathname === '/' && value === url.origin);
  if (!exact || url.username || url.password || url.search || url.hash || !/^[a-z0-9.-]+$/.test(url.hostname) || !/^(?:\/[A-Za-z0-9._~-]+)*\/?$/.test(url.pathname)
    || /\/\.{1,2}(?:\/|$)/.test(url.pathname) || (url.protocol !== 'https:' && !local)) throw new Error('The OpenID Connect issuer is not valid');
  return value;
}

/** The two hosts. They must differ: everything that keeps pages from the app rests on that. */
export function origins(env: { APP_ORIGIN: string; CONTENT_ORIGIN: string }): { app: string; content: string } {
  const app = checked(env.APP_ORIGIN), content = checked(env.CONTENT_ORIGIN);
  if (new URL(app).hostname === new URL(content).hostname) throw new Error('The app and content hosts must differ');
  return { app, content };
}
