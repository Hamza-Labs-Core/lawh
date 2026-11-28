import { useEffect, useRef } from 'preact/hooks';
import { call, CallError } from './api';

const MAX_WATCHED = 10;
const DEBOUNCE_MS = 150;
const FOCUS_THROTTLE_MS = 2_000;
const FALLBACK_POLL_MS = 30_000;
const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 10_000;

export type LiveReason = 'ping' | 'resume' | 'poll' | 'manual';

interface Entry {
  slug: string;
  ws: WebSocket | null;
  timer: number;
  backoff: number;
  stopped: boolean;
}

/**
 * Keeps a screen up to date: connects per-project WebSockets when `live` is on, refreshes on
 * tab visibility / focus / bfcache restore / same-tab clicks, and falls back to 30s polling
 * while visible when no live socket is open.
 */
export function useLiveProjects(
  projects: readonly string[],
  liveEnabled: boolean,
  onUpdate: (reason: LiveReason) => void,
): void {
  const callback = useRef(onUpdate);
  callback.current = onUpdate;

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const slug of projects) {
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    unique.push(slug);
  }
  unique.sort();
  const key = unique.slice(0, MAX_WATCHED).join('\0');

  useEffect(() => {
    const slugs = key ? key.split('\0') : [];
    const canSocket = liveEnabled && slugs.length > 0 && typeof WebSocket !== 'undefined';
    let disposed = false;
    let debounceTimer = 0;
    let lastResume = 0;
    const stop = new AbortController();
    const entries: Entry[] = slugs.map((slug) => ({
      slug,
      ws: null,
      timer: 0,
      backoff: INITIAL_BACKOFF_MS,
      stopped: false,
    }));

    const trigger = (reason: LiveReason) => {
      if (disposed) return;
      callback.current(reason);
    };

    const schedulePing = () => {
      if (disposed || debounceTimer) return;
      debounceTimer = setTimeout(() => {
        debounceTimer = 0;
        trigger('ping');
      }, DEBOUNCE_MS) as unknown as number;
    };

    const closeAll = (reason = 'cleanup') => {
      for (const entry of entries) {
        if (entry.timer) {
          clearTimeout(entry.timer);
          entry.timer = 0;
        }
        if (entry.ws) {
          const sock = entry.ws;
          entry.ws = null;
          sock.onopen = null;
          sock.onmessage = null;
          sock.onclose = null;
          sock.onerror = null;
          try { sock.close(1000, reason); } catch { /* already closed */ }
        }
      }
    };

    const isHidden = () => document.visibilityState === 'hidden';

    const scheduleReconnect = (entry: Entry, delay?: number) => {
      if (disposed || entry.stopped || !canSocket || isHidden()) return;
      if (entry.timer) clearTimeout(entry.timer);
      const wait = delay ?? entry.backoff;
      entry.backoff = Math.min(MAX_BACKOFF_MS, entry.backoff * 2);
      entry.timer = setTimeout(() => {
        entry.timer = 0;
        void connect(entry);
      }, wait) as unknown as number;
    };

    const connect = async (entry: Entry) => {
      if (disposed || entry.stopped || !canSocket || entry.ws || isHidden()) return;
      try {
        const ticket = await call<{ url: string; expiresAt: number }>('POST', '/live/ticket', { project: entry.slug }, stop.signal);
        if (disposed || entry.stopped || entry.ws || isHidden()) return;
        const ws = new WebSocket(ticket.url);
        entry.ws = ws;
        ws.onopen = () => {
          entry.backoff = INITIAL_BACKOFF_MS;
        };
        ws.onmessage = () => {
          schedulePing();
        };
        ws.onclose = (event) => {
          if (entry.ws === ws) entry.ws = null;
          if (disposed || entry.stopped || isHidden()) return;
          if (event.reason === 'live_off') {
            entry.stopped = true;
            return;
          }
          scheduleReconnect(entry, event.reason === 'expired' ? INITIAL_BACKOFF_MS : undefined);
        };
        ws.onerror = () => {
          // `onclose` always follows and handles cleanup/reconnect.
        };
      } catch (error) {
        if (stop.signal.aborted || disposed) return;
        if (error instanceof CallError && (error.status === 404 || error.status === 401 || error.status === 403)) {
          entry.stopped = true;
          return;
        }
        scheduleReconnect(entry);
      }
    };

    const connectAll = () => {
      if (!canSocket || disposed || isHidden()) return;
      for (const entry of entries) {
        if (!entry.stopped && !entry.ws && !entry.timer) void connect(entry);
      }
    };

    const hasOpenSocket = () => entries.some((entry) => entry.ws?.readyState === WebSocket.OPEN);

    const onVisibility = () => {
      if (isHidden()) {
        closeAll('hidden');
        return;
      }
      lastResume = Date.now();
      trigger('resume');
      connectAll();
    };

    const onFocus = () => {
      if (isHidden()) return;
      const now = Date.now();
      if (now - lastResume < FOCUS_THROTTLE_MS) return;
      lastResume = now;
      trigger('resume');
      connectAll();
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      lastResume = Date.now();
      trigger('resume');
      connectAll();
    };

    const onManualRefresh = () => {
      trigger('manual');
    };

    const pollTimer = setInterval(() => {
      if (disposed || isHidden()) return;
      if (!hasOpenSocket()) trigger('poll');
    }, FALLBACK_POLL_MS);

    document.addEventListener('visibilitychange', onVisibility);
    addEventListener('focus', onFocus);
    addEventListener('pageshow', onPageShow);
    addEventListener('lawh:refresh', onManualRefresh);
    connectAll();

    return () => {
      disposed = true;
      stop.abort();
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      removeEventListener('focus', onFocus);
      removeEventListener('pageshow', onPageShow);
      removeEventListener('lawh:refresh', onManualRefresh);
      closeAll('unmount');
    };
  }, [key, liveEnabled]);
}
