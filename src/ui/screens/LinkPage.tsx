import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { useEffect, useState } from 'preact/hooks';
import { call, CallError, problemOf } from '../api';
import { Failure, Fill, Heading, useBusy, useSettings, useText } from '../app';
import { goToProvider, providerName, useProvider } from '../oidc';
import type { Key } from '../i18n';

interface Offer { challengeId: string; options: Parameters<typeof startRegistration>[0]['optionsJSON']; recovery?: boolean; link: { kind: 'owner' | 'invite' | 'reset'; name: string; team: string | null; level: number | null; inviter: string | null } }

/** Setup, invite and reset links. The token is after the `#`, so it never reaches a server in an address. */
export function LinkPage({ token, onDone }: { token: string; onDone: (recovery: boolean) => void }) {
  const t = useText(), { lang } = useSettings(), provider = useProvider(), [busy, run] = useBusy(), [link, setLink] = useState<Offer['link'] | 'bad' | 'offline' | 'wait' | 'failed' | null>(null), [problem, setProblem] = useState<string | null>(null);
  const fetchOffer = () => call<Offer>('POST', '/link/options', { token });
  const load = async () => {
    setLink(null);
    try { setLink((await fetchOffer()).link); }
    catch (error) { setLink(error instanceof CallError && error.status === 404 ? 'bad' : problemOf(error)); }
  };
  useEffect(() => { void load(); }, [token]);
  if (link === null) return <section class="card narrow"><p class="muted" role="status">{t('loading')}</p></section>;
  if (link === 'bad') return <section class="card narrow"><Heading class="brand">{t('app')}</Heading><p role="status">{t('badLink')}</p></section>;
  if (typeof link === 'string') return <section class="card narrow"><Failure>{t(link)}</Failure><button class="plain wide" onClick={() => void load()}>{t('retry')}</button></section>;
  const register = async () => {
    setProblem(null);
    try {
      // A challenge made now: one from when the page opened may be old or used, and the new passkey would be lost.
      const { challengeId, options, recovery } = await fetchOffer();
      await call('POST', '/link', { token, challengeId, response: await startRegistration({ optionsJSON: options }) });
      onDone(Boolean(recovery));
    } catch (error) {
      if (error instanceof CallError && error.status === 404) setLink('bad');
      // Closing the browser's own window is no failure to show.
      else if (!(error instanceof Error && error.name === 'NotAllowedError')) setProblem(t(problemOf(error)));
    }
  };
  // The token goes in the body; the provider sends the browser back to the app, signed in.
  const withProvider = async () => {
    setProblem(null);
    try { await goToProvider('/oidc/start', { purpose: 'join', token }); } catch (error) {
      if (error instanceof CallError && error.status === 404) setLink('bad'); else setProblem(t(problemOf(error)));
    }
  };
  return (
    <section class="card narrow">
      <p class="logo">{t('app')}</p>
      <Heading><Fill text="welcome" name={link.name} /></Heading>
      <p>{link.kind === 'invite' ? <Fill text="inviteLink" inviter={link.inviter ?? ''} team={link.team ?? ''} level={t(`level${link.level}` as Key)} /> : t(link.kind === 'owner' ? 'ownerLink' : 'resetLink')}</p>
      {browserSupportsWebAuthn()
        ? <><button class="primary" disabled={busy} onClick={() => run(register)}>{t(link.kind === 'invite' ? 'join' : 'create')}</button><p class="muted">{t('passkeyHelp')}</p></>
        : !provider && <p>{t('noPasskeysHere')}</p>}
      {provider && <button class={browserSupportsWebAuthn() ? 'plain wide' : 'primary'} disabled={busy} onClick={() => run(withProvider)}><Fill text="continueWith" name={providerName(provider, lang)} /></button>}
      {problem && <Failure>{problem}</Failure>}
    </section>
  );
}
