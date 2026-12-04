import { useEffect, useState } from 'preact/hooks';
import { call } from './api';
import type { Key, Lang } from './i18n';

/** The copy's own OpenID Connect provider, when it has one. */
export interface Provider { name: { en: string; ar: string } }

export const providerName = (provider: Provider, lang: Lang): string => provider.name[lang] || provider.name.en;

/** Whether the copy offers a provider. Asked once a page; null while asking, when it has none, or offline. */
let asked: Promise<Provider | null> | null = null;
export function useProvider(): Provider | null {
  const [provider, setProvider] = useState<Provider | null>(null);
  useEffect(() => {
    asked ??= call<{ oidc: Provider | null }>('GET', '/sign-in/methods').then((r) => r.oidc, () => { asked = null; return null; });
    let live = true;
    void asked.then((p) => { if (live) setProvider(p); });
    return () => { live = false; };
  }, []);
  return provider;
}

/** Saves the request and leaves for the provider, which sends the browser back to the app. */
export async function goToProvider(path: '/oidc/start' | '/identities', body: Record<string, string> = {}): Promise<void> {
  const { url } = await call<{ url: string }>('POST', path, body);
  location.assign(url);
}

const OUTCOMES: Record<string, Key> = {
  linked: 'signinLinked', no_account: 'signinNoAccount', expired: 'signinExpired', cancelled: 'signinCancelled',
  taken: 'signinTaken', bad_link: 'badLink', off: 'signinOff', failed: 'failed',
};

/** What the provider's return said (`?signin=`), read once and taken out of the address. */
export function takeOutcome(): { text: Key; good: boolean } | null {
  const params = new URLSearchParams(location.search), outcome = params.get('signin');
  if (outcome === null) return null;
  params.delete('signin');
  const rest = params.toString();
  history.replaceState(history.state, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
  const text = OUTCOMES[outcome];
  return text ? { text, good: outcome === 'linked' } : null;
}
