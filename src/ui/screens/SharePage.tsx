import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { call, CallError, problemOf, type SharedReading } from '../api';
import { Failure, Fill, Heading, useSettings, useText } from '../app';
import { discard, type Media, readBridgeMessage } from '../bridgeHost';
import { digits, translate } from '../i18n';
import { LeaveDialog } from './PageView';
import { taken, Viewer } from './Viewer';

const CALM = { closedAt: 0, again: 0 };

/** A single published page opened via a guest share link: read-only, sandboxed, with full-size image viewer. */
export function SharePage({ token }: { token: string }) {
  const t = useText(), { lang, mode } = useSettings();
  const [page, setPage] = useState<SharedReading | 'bad' | 'offline' | 'wait' | 'failed' | null>(null);
  const [tries, setTries] = useState(0), [slow, setSlow] = useState(false), [link, setLink] = useState<string | null>(null), [media, setMedia] = useState<Media | null>(null);
  const frame = useRef<HTMLIFrameElement>(null), ready = useRef(false), theme = useRef({ mode, lang });
  theme.current = { mode, lang };
  const opening = useRef({ ...CALM }), dialogOpen = useRef(false), [blocked, setBlocked] = useState(false), [pushy, setPushy] = useState(false);
  const blockedNow = useRef(false), shown = useRef<number | null>(null), pressed = useRef(0), refocus = useRef(0);
  blockedNow.current = blocked;
  const open = link !== null || media !== null;
  dialogOpen.current = open;
  shown.current = media?.index ?? null;
  const held = useRef<Media | null>(null);
  const showMedia = (next: Media | null) => {
    if (held.current && !taken.has(held.current)) discard(held.current.picture);
    held.current = next;
    setMedia(next);
  };
  const closed = () => { opening.current.closedAt = Date.now(); };
  const mayOpen = (): boolean => {
    if (blockedNow.current) return false;
    const since = Date.now() - opening.current.closedAt;
    if (dialogOpen.current || since < 300) { opening.current.again++; return false; }
    if (Date.now() - pressed.current < 600) return false;
    if (navigator.userActivation?.isActive === false || document.activeElement !== frame.current) return false;
    opening.current.again = since < 15_000 ? opening.current.again + 1 : Math.max(0, opening.current.again - 1);
    setPushy(opening.current.again >= 3);
    dialogOpen.current = true;
    return true;
  };
  const wanted = useRef<number | null>(null);
  const moveTo = (index: number) => { wanted.current = index; frame.current?.contentWindow?.postMessage({ type: 'lawh:show-media', index }, '*'); };
  const closeMedia = () => {
    const index = shown.current;
    closed(); showMedia(null); wanted.current = null;
    refocus.current = setTimeout(() => { frame.current?.focus(); frame.current?.contentWindow?.postMessage({ type: 'lawh:focus-media', index }, '*'); }) as unknown as number;
  };
  const cancelLink = () => { closed(); setLink(null); };
  const openedLink = () => { opening.current = { ...CALM }; setLink(null); };
  const block = pushy ? () => { setBlocked(true); setPushy(false); clearTimeout(refocus.current); showMedia(null); setLink(null); wanted.current = null; } : null;
  const sendTheme = () => frame.current?.contentWindow?.postMessage({ type: 'lawh:theme', ...theme.current }, '*');

  useEffect(() => {
    const stop = new AbortController();
    setPage(null); setSlow(false); setLink(null); showMedia(null); wanted.current = null; clearTimeout(refocus.current); ready.current = false; opening.current = { ...CALM }; setBlocked(false); setPushy(false);
    if (!token) { setPage('bad'); return () => stop.abort(); }
    call<SharedReading>('POST', '/share', { token, mode: theme.current.mode, lang: theme.current.lang }, stop.signal)
      .then(setPage, (error: unknown) => { if (!stop.signal.aborted) setPage(error instanceof CallError && error.status === 404 ? 'bad' : problemOf(error)); });
    return () => stop.abort();
  }, [token, tries]);

  const url = page !== null && typeof page === 'object' ? page.frame : null;
  useEffect(() => {
    if (url === null) return;
    const timer = setTimeout(() => { if (!ready.current) setSlow(true); }, 10_000);
    return () => clearTimeout(timer);
  }, [url]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const message = readBridgeMessage(event, frame.current?.contentWindow);
      if (message?.type === 'open-media' && shown.current !== null) {
        if (message.asked && message.index === wanted.current) { wanted.current = null; showMedia(message); } else {
          if (!message.asked) opening.current.again++;
          discard(message.picture);
        }
      } else if (message?.type === 'open-media') {
        if (!message.asked && mayOpen()) showMedia(message); else discard(message.picture);
      } else if (message?.type === 'open-link' && mayOpen()) setLink(message.url);
      if (message?.type === 'outline') { ready.current = true; setSlow(false); sendTheme(); }
    };
    const onPress = () => { pressed.current = Date.now(); };
    addEventListener('message', onMessage);
    for (const type of ['pointerdown', 'pointerup', 'keydown', 'keyup']) addEventListener(type, onPress, true);
    return () => {
      removeEventListener('message', onMessage);
      for (const type of ['pointerdown', 'pointerup', 'keydown', 'keyup']) removeEventListener(type, onPress, true);
      clearTimeout(refocus.current);
      if (held.current && !taken.has(held.current)) discard(held.current.picture);
    };
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    let away = false;
    const keep = () => {
      const dialog = [...document.querySelectorAll<HTMLElement>('dialog[open]')].at(-1), at = document.activeElement;
      if (!dialog || !document.hasFocus() || (dialog.contains(at) && (!away || at?.tagName === 'IFRAME'))) return;
      away = false;
      if (at instanceof HTMLElement) at.blur();
      focus();
      (at !== dialog && dialog.contains(at) && at instanceof HTMLElement ? at : dialog.querySelector('button'))?.focus();
    };
    const onBlur = () => { away = true; }, onFocus = () => { away = false; };
    const timer = setInterval(keep, 100);
    addEventListener('blur', onBlur);
    addEventListener('focus', onFocus);
    return () => { clearInterval(timer); removeEventListener('blur', onBlur); removeEventListener('focus', onFocus); };
  }, [open]);

  useEffect(() => { sendTheme(); }, [mode, lang]);

  if (page === null) return <p class="muted" role="status">{t('loading')}</p>;
  if (page === 'bad') return <section class="card narrow"><Heading class="brand">{t('app')}</Heading><p role="status">{t('badShareLink')}</p></section>;
  if (typeof page === 'string') return <section class="card narrow"><Failure>{t(page)}</Failure><button class="plain wide" onClick={() => setTries(tries + 1)}>{t('retry')}</button></section>;

  return (
    <div class="reader">
      <div class="reader-bar">
        <div class="reader-title">
          <Heading><bdi lang={page.lang}>{page.title}</bdi></Heading>
          <p class="muted">{t('guestView')}{lang === 'ar' ? '، ' : ', '}<Fill text="version" n={digits(lang, page.version)} /></p>
        </div>
      </div>
      {slow && <p class="notice" role="status">{t('slow')} <button class="text" onClick={() => setTries(tries + 1)}>{t('reload')}</button></p>}
      <div class="reader-body">
        <iframe key={page.frame} ref={frame} class="page-frame" title={translate(lang, 'pageFrame', { title: page.title })} sandbox="allow-scripts" referrerpolicy="no-referrer" src={page.frame} onLoad={sendTheme} />
      </div>
      {media !== null && <Viewer media={media} frameUrl={page.viewer} onMove={moveTo} onClose={closeMedia} onBlock={block} />}
      {link !== null && <LeaveDialog url={link} returnTo={frame.current} onClose={cancelLink} onOpened={openedLink} onBlock={block} />}
    </div>
  );
}
