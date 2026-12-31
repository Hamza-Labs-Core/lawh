import { render } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { call, CallError, type Listed, type Me, type ProjectName } from './api';
import { Failure, go, Link, SettingsProvider, TopBar, useSettings, useText } from './app';
import { digits } from './i18n';
import { ApproveDevice, AskDevice } from './screens/Device';
import { Account } from './screens/Account';
import { Connect } from './screens/Connect';
import { Settings } from './screens/Settings';
import { Comments } from './screens/Comments';
import { Decisions } from './screens/Decisions';
import { Library } from './screens/Library';
import { LinkPage } from './screens/LinkPage';
import { PageView } from './screens/PageView';
import { SharePage } from './screens/SharePage';
import { SignIn } from './screens/SignIn';

// Taken out of the address at once, so it stays out of the history and of anything that copies the address.
let linkToken = location.pathname === '/link' ? location.hash.slice(1) : '';
if (linkToken) history.replaceState(null, '', '/link');
const takeShareHash = (): string => {
  if (location.pathname !== '/share' || location.hash.length <= 1) return '';
  const next = location.hash.slice(1);
  history.replaceState(null, '', '/share');
  return next;
};
const initialShareToken = takeShareHash();

/** Where to go. On a phone it is at the bottom, in reach of a thumb. */
function Nav({ path, search }: { path: string; search: string }) {
  const t = useText(), { lang } = useSettings(), menuId = useId();
  const [waiting, setWaiting] = useState<{ count: number; more: boolean } | null>(null);
  const [projects, setProjects] = useState<ProjectName[] | null>(null);
  const [open, setOpen] = useState(false);
  const drop = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  // After an answer at once (replacing any older request); on moving around or coming back, reuse a pending one and wait a minute after a reply.
  const counted = useRef(0), inFlight = useRef<AbortController | null>(null), projectsFlight = useRef<AbortController | null>(null);
  const load = (force: boolean) => {
    if (!force && (inFlight.current || Date.now() - counted.current <= 60_000)) return;
    inFlight.current?.abort();
    const stop = new AbortController();
    inFlight.current = stop;
    call<{ count: number; more: boolean }>('GET', '/decisions/count', undefined, stop.signal).then(
      (next) => { if (inFlight.current === stop) { inFlight.current = null; counted.current = Date.now(); setWaiting(next); } },
      () => { if (inFlight.current === stop) inFlight.current = null; },
    );
  };
  const loadProjects = () => {
    projectsFlight.current?.abort();
    const stop = new AbortController();
    projectsFlight.current = stop;
    call<Listed<ProjectName>>('GET', '/projects', undefined, stop.signal).then(
      (r) => { if (projectsFlight.current === stop) { projectsFlight.current = null; setProjects(r.items); if (r.items.length === 0) setOpen(false); } },
      () => { if (projectsFlight.current === stop) projectsFlight.current = null; },
    );
  };
  useEffect(() => {
    loadProjects();
    const onChanged = () => load(true);
    const onProjects = () => loadProjects();
    const onRefresh = () => { setOpen(false); load(true); loadProjects(); };
    const onVisible = () => { if (document.visibilityState === 'visible') load(false); };
    addEventListener('lawh:decisions', onChanged);
    addEventListener('lawh:projects', onProjects);
    addEventListener('lawh:refresh', onRefresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      inFlight.current?.abort(); inFlight.current = null;
      projectsFlight.current?.abort(); projectsFlight.current = null;
      removeEventListener('lawh:decisions', onChanged);
      removeEventListener('lawh:projects', onProjects);
      removeEventListener('lawh:refresh', onRefresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  useEffect(() => { load(false); }, [path]);
  useEffect(() => { setOpen(false); }, [path, search]);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => { if (!drop.current?.contains(event.target as Node | null)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const n = waiting ? digits(lang, waiting.count) + (waiting.more ? '+' : '') : '';
  const isPages = path === '/' || path.startsWith('/p/');
  const activeProject = path === '/' ? (new URLSearchParams(search).get('project') ?? '') : '';
  const hasProjects = Boolean(projects && projects.length > 0);
  return (
    <nav class="places" aria-label={t('app')}>
      <div class="nav-drop" ref={drop}>
        <button
          ref={trigger}
          type="button"
          class="nav-trigger"
          aria-expanded={hasProjects ? open : undefined}
          aria-controls={hasProjects ? menuId : undefined}
          data-current={isPages || undefined}
          onClick={() => { if (projects === null || projects.length > 0) setOpen((was) => !was); else go('/'); }}
        >
          <span>{t('pages')}</span>
          {hasProjects && (
            <svg class="nav-caret" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M2.5 4.5 6 8l3.5-3.5" />
            </svg>
          )}
        </button>
        {hasProjects && (
          <div id={menuId} class="nav-menu" hidden={!open}>
            <Link to="/" current={path === '/' && !activeProject}>{t('allProjects')}</Link>
            <span class="nav-menu-sep" aria-hidden="true" />
            {projects!.map((p) => (
              <Link key={p.slug} to={`/?project=${encodeURIComponent(p.slug)}`} current={path === '/' && activeProject === p.slug}>
                <bdi>{p.name[lang]}</bdi>
              </Link>
            ))}
          </div>
        )}
      </div>
      <Link to="/decisions" current={path === '/decisions'}>{t('decisions')}{waiting !== null && waiting.count > 0 && <> <span class="badge">{n}</span></>}</Link>
      <Link to="/comments" current={path === '/comments'}>{t('comments')}</Link>
      <Link to="/settings" current={path.startsWith('/settings')}>{t('settings')}</Link>
    </nav>
  );
}

function App() {
  const t = useText(), [place, setPlace] = useState({ path: location.pathname, search: location.search, hash: location.hash }), [me, setMe] = useState<Me | 'nobody' | 'failed' | null>(null);
  const [share, setShare] = useState({ token: initialShareToken, seq: 0 });
  const load = async () => {
    try { setMe(await call<Me>('GET', '/me')); }
    catch (error) { setMe(error instanceof CallError && (error.status === 401 || error.status === 404) ? 'nobody' : 'failed'); }
  };
  useEffect(() => {
    if (location.pathname !== '/share') void load();
    const onMove = () => {
      const nextShare = takeShareHash();
      if (nextShare) setShare((s) => ({ token: nextShare, seq: s.seq + 1 }));
      setPlace({ path: location.pathname, search: location.search, hash: location.hash });
    };
    const onOut = () => {
      setMe('nobody');
      void (async () => {
        const shells = (await caches.keys()).filter((name) => name.startsWith('lawh-shell-'));
        await Promise.allSettled(shells.map((name) => caches.delete(name)));
      })().catch(() => undefined);
    };
    addEventListener('popstate', onMove);
    addEventListener('hashchange', onMove);
    addEventListener('lawh:signed-out', onOut);
    return () => { removeEventListener('popstate', onMove); removeEventListener('hashchange', onMove); removeEventListener('lawh:signed-out', onOut); };
  }, []);
  const swReady = typeof me === 'object' && me !== null && me.instance;
  useEffect(() => {
    if (!swReady || !('serviceWorker' in navigator)) return;
    const register = () => { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined); };
    if (document.readyState === 'complete') { register(); return; }
    addEventListener('load', register, { once: true });
    return () => removeEventListener('load', register);
  }, [swReady]);
  // The link or code is used: Back must not return to it.
  const arrive = (after = '/') => { linkToken = ''; go(after, true); setMe(null); void load(); };
  const { path, search } = place, reading = /^\/p\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(path);
  let screen;
  if (path === '/share') screen = <SharePage key={share.seq} token={share.token} />;
  else if (path === '/link') screen = <LinkPage token={linkToken} onDone={(recovery) => arrive(recovery ? '/settings/agents?reset=1' : '/')} />;
  else if (me === null) screen = <section class="card narrow"><p class="muted">{t('loading')}</p></section>;
  else if (me === 'failed') screen = <section class="card narrow"><Failure>{t('offline')}</Failure><button class="plain wide" onClick={() => { setMe(null); void load(); }}>{t('retry')}</button></section>;
  else if (me === 'nobody') screen = path === '/device' ? <AskDevice onDone={arrive} /> : <SignIn onDone={() => { if (path === '/sign-in') arrive('/'); else { setMe(null); void load(); } }} />;
  else if (path === '/approve') screen = <ApproveDevice onSignedOut={() => { setMe(null); void load(); }} />;
  else if (!me.instance) screen = <Account me={me} onChange={() => void load()} />;
  else if (path === '/connect') screen = <Connect me={me} onSignedOut={() => { setMe(null); void load(); }} />;
  else if (path.startsWith('/settings')) screen = <Settings path={path} search={search} me={me} onChange={() => void load()} />;
  else if (reading) screen = <PageView project={reading[1]!} slug={reading[2]!} search={search} hash={place.hash} me={me} />;
  else if (path === '/comments') screen = <Comments me={me} />;
  else if (path === '/decisions') screen = <Decisions search={search} me={me} />;
  else {
    if (path === '/sign-in') go('/', true);
    screen = <Library search={search} me={me} />;
  }
  return <><TopBar guest={path === '/share'}>{path !== '/share' && typeof me === 'object' && me !== null && me.instance && <Nav path={path} search={search} />}</TopBar>{/* A new screen starts over; the link page doesn't depend on who is signed in. */}<main key={path === '/link' || path === '/share' ? path : path.startsWith('/settings') && typeof me === 'object' && me ? `/settings ${me.id}` : `${path} ${typeof me === 'object' && me ? me.id : me}`}>{screen}</main></>;
}

render(<SettingsProvider><App /></SettingsProvider>, document.getElementById('app')!);
