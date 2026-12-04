import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { useEffect, useState } from 'preact/hooks';
import { call, CallError, type Listed, type Me, problemOf } from '../api';
import { Failure, Fill, go, Heading, Link, useBusy, useSettings, useText } from '../app';
import { day } from '../i18n';
import { goToProvider, type Provider, providerName, takeOutcome } from '../oidc';

type Problem = 'offline' | 'wait' | 'failed' | 'lastPasskey';
interface Session { id: string; label: string; createdAt: number; lastSeenAt: number; current: boolean }
interface Passkey { id: string; label: string; createdAt: number; lastUsedAt: number | null }
interface Identity { id: string; issuer: string; current: boolean; createdAt: number; lastUsedAt: number | null }

/** Who is signed in, their devices and passkeys, and the owner's switch. `inside`: part of the settings screen. */
export function Account({ me, onChange, inside = false }: { me: Me; onChange: () => void; inside?: boolean }) {
  const t = useText(), [busy, run] = useBusy(), [problem, setProblem] = useState<Problem | null>(null), [asking, setAsking] = useState(false);
  const act = (what: () => Promise<unknown>) => run(async () => { setProblem(null); try { await what(); onChange(); } catch (error) { setProblem(problemOf(error)); } });
  const who = <Fill text="signedIn" name={me.name} />;
  return (
    <>
      <section class={inside ? 'card form' : 'card narrow'}>
        {inside ? <h2>{who}</h2> : <Heading>{who}</Heading>}
        {me.isOwner && <p>{t(me.instance ? 'isOn' : 'isOff')}</p>}
        {me.isOwner && !me.instance && <button class="primary" disabled={busy} onClick={() => act(() => call('PUT', '/switches/instance', { on: true }))}>{t('turnOn')}</button>}
        {me.instance && !inside && <Link class="primary as-button" to="/">{t('pages')}</Link>}
        {me.instance && <button class="plain wide" onClick={() => go('/approve')}>{t('approveTitle')}</button>}
        {me.isOwner && me.instance && inside && (asking
          ? <><p class="failure">{t('turnOffHelp')}</p><div class="row"><button class="plain" disabled={busy} onClick={() => act(() => call('PUT', '/switches/instance', { on: false }))}>{t('turnOffSure')}</button><button class="plain" disabled={busy} onClick={() => setAsking(false)}>{t('cancel')}</button></div></>
          : <button class="plain wide" onClick={() => setAsking(true)}>{t('turnOff')}</button>)}
        <button class="plain wide" disabled={busy} onClick={() => act(() => call('DELETE', '/sessions/current'))}>{t('signOut')}</button>
        {problem && <Failure>{t(problem)}</Failure>}
      </section>
      {inside && me.instance && <Devices />}
    </>
  );
}

function Devices() {
  const t = useText(), { lang } = useSettings(), [sessions, setSessions] = useState<Session[] | null>(null), [passkeys, setPasskeys] = useState<Passkey[] | null>(null), [busy, run] = useBusy(), [problem, setProblem] = useState<Problem | null>(null), [tries, setTries] = useState(0);
  // `off`: the copy has no OpenID Connect provider, and the section isn't shown.
  const [identities, setIdentities] = useState<{ name: Provider['name']; items: Identity[] } | 'off' | null>(null), [outcome] = useState(takeOutcome);
  useEffect(() => {
    const stop = new AbortController(), failed = (error: unknown) => { if (!stop.signal.aborted) setProblem(problemOf(error)); };
    setProblem(null);
    call<Listed<Session>>('GET', '/sessions', undefined, stop.signal).then((r) => setSessions(r.items), failed);
    call<Listed<Passkey>>('GET', '/passkeys', undefined, stop.signal).then((r) => setPasskeys(r.items), failed);
    call<{ name: Provider['name']; items: Identity[] }>('GET', '/identities', undefined, stop.signal)
      .then(setIdentities, (error: unknown) => { if (error instanceof CallError && error.status === 404) setIdentities('off'); else failed(error); });
    return () => stop.abort();
  }, [tries]);
  const linked = typeof identities === 'object' && identities !== null ? identities.items : [];
  // The last way in stays: passkeys and sign-ins of the provider used now.
  const ways = (passkeys?.length ?? 0) + linked.filter((i) => i.current).length;
  const act = (what: () => Promise<unknown>) => run(async () => {
    setProblem(null);
    try { await what(); } catch (error) {
      // Closing the browser's own window is no failure to show.
      if (!(error instanceof Error && error.name === 'NotAllowedError')) setProblem(error instanceof CallError && error.status === 409 ? 'lastPasskey' : problemOf(error));
    }
  });
  const add = () => act(async () => {
    const { challengeId, options } = await call<{ challengeId: string; options: Parameters<typeof startRegistration>[0]['optionsJSON'] }>('POST', '/passkeys/options');
    await call('POST', '/passkeys', { challengeId, response: await startRegistration({ optionsJSON: options }) });
    setTries((n) => n + 1);
  });
  return (
    <>
      <section class="card form">
        <h2>{t('passkeys')}</h2>
        {passkeys === null && !problem && <p class="muted" role="status">{t('loading')}</p>}
        <ul class="rows">{passkeys?.map((k) => (
          <li key={k.id}><div><strong><bdi dir="auto">{k.label}</bdi></strong><p class="muted"><Fill text="addedOn" date={day(lang, k.createdAt)} />{lang === 'ar' ? '، ' : ', '}{k.lastUsedAt === null ? t('neverUsed') : <Fill text="lastUsed" date={day(lang, k.lastUsedAt)} />}</p></div>
            {ways > 1 && <button class="plain" disabled={busy} onClick={() => act(async () => { await call('DELETE', `/passkeys/${k.id}`); setPasskeys((now) => now && now.filter((o) => o.id !== k.id)); })}>{t('remove')}</button>}</li>
        ))}</ul>
        {browserSupportsWebAuthn() && <button class="plain wide" disabled={busy} onClick={add}>{t('addPasskey')}</button>}
      </section>
      {typeof identities === 'object' && identities !== null && (
        <section class="card form">
          <h2>{t('linkedSignIns')}</h2>
          <p class="muted"><Fill text="linkedSignInsHelp" name={providerName(identities, lang)} /></p>
          {outcome && (outcome.good ? <p role="status">{t(outcome.text)}</p> : <Failure>{t(outcome.text)}</Failure>)}
          {linked.length === 0 ? <p class="muted">{t('noLinked')}</p> : <ul class="rows">{linked.map((i) => (
            <li key={i.id}><div><strong>{i.current ? <bdi dir="auto">{providerName(identities, lang)}</bdi> : <>{t('otherProvider')} <bdi dir="ltr">{new URL(i.issuer).host}</bdi></>}</strong>
              <p class="muted"><Fill text="addedOn" date={day(lang, i.createdAt)} />{lang === 'ar' ? '، ' : ', '}{i.lastUsedAt === null ? t('neverUsed') : <Fill text="lastUsed" date={day(lang, i.lastUsedAt)} />}</p></div>
              {(!i.current || ways > 1) && <button class="plain" disabled={busy} onClick={() => act(async () => { await call('DELETE', `/identities/${i.id}`); setIdentities((now) => (typeof now === 'object' && now !== null ? { ...now, items: now.items.filter((o) => o.id !== i.id) } : now)); })}>{t('unlink')}</button>}</li>
          ))}</ul>}
          <button class="plain wide" disabled={busy} onClick={() => act(() => goToProvider('/identities'))}><Fill text="linkProvider" name={providerName(identities, lang)} /></button>
        </section>
      )}
      <section class="card form">
        <h2>{t('devices')}</h2>
        <ul class="rows">{sessions?.map((s) => (
          <li key={s.id}><div><strong><bdi dir="auto">{s.label}</bdi></strong>{s.current && <> <span class="status decided">{t('thisDevice')}</span></>}<p class="muted"><Fill text="lastSeen" date={day(lang, s.lastSeenAt)} /></p></div>
            {!s.current && <button class="plain" disabled={busy} onClick={() => act(async () => { await call('DELETE', `/sessions/${s.id}`); setSessions((now) => now && now.filter((o) => o.id !== s.id)); })}>{t('endSession')}</button>}</li>
        ))}</ul>
        {problem && <><Failure>{t(problem)}</Failure>{(sessions === null || passkeys === null || identities === null) && <button class="plain" onClick={() => setTries((n) => n + 1)}>{t('retry')}</button>}</>}
      </section>
    </>
  );
}
