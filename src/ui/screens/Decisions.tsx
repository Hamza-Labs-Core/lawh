import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { type Answer, call, CallError, type Decision, type Listed, type Me, problemOf, type ProjectName } from '../api';
import { Failure, Fill, Heading, Link, useBusy, useSettings, useText } from '../app';
import type { Section } from '../bridgeHost';
import { day, digits } from '../i18n';
import { useLiveProjects } from '../live';

/**
 * What was chosen and written but not recorded yet, with the wording it was for. In memory only: closing the panel or
 * moving to another screen keeps it, signing out ends it. A choice is for one wording; notes carry over to the next.
 */
const drafts = new Map<string, { revision: number; option: string | null; notes: string }>();
addEventListener('lawh:signed-out', () => drafts.clear());
const NO_DRAFT = { option: null, notes: '' };
function draftFor(place: string, revision: number): { option: string | null; notes: string } {
  const kept = drafts.get(place);
  return !kept ? NO_DRAFT : kept.revision === revision ? kept : { option: null, notes: kept.notes };
}

/** Tells the bar to count again. */
const changed = () => dispatchEvent(new Event('lawh:decisions'));

/** Compact fingerprint for detecting whether a live refresh changed any decision state. */
export const decisionSignature = (items: readonly Decision[]): string =>
  items.map((d) => `${d.id}:${d.revision}:${d.status}:${d.answerSeq}:${d.agreement.length}`).join('|');

const toAnswer = (d: Decision): boolean => d.status === 'open' || d.status === 'stale';
/** How many are for this person to answer now. */
export const left = (items: Decision[], me: Me): number => items.filter((d) => d.mayAnswer && toAnswer(d) && !(d.answersNeeded > 1 && d.agreement.some((a) => a.answeredBy.id === me.id))).length;

/** Finds the active decision linked to a picture's nearby bookmark anchors, or a page's lone whole-page decision. */
export function relatedDecision(items: readonly Decision[], anchors: readonly string[]): Decision | null {
  const active = items.filter((d) => d.status !== 'withdrawn');
  if (active.length === 0) return null;
  const pick = (matches: Decision[]) => matches.find(toAnswer) ?? matches[0] ?? null;
  for (const id of anchors) {
    const direct = pick(active.filter((d) => d.section === id || d.options.some((o) => o.section === id)));
    if (direct) return direct;
  }
  for (const id of anchors) {
    const byKey = pick(active.filter((d) => d.section === null && (d.key === id || `s-${d.key}` === id)));
    if (byKey) return byKey;
  }
  const pageWide = active.filter((d) => d.section === null);
  return pageWide.length === 1 && active.length === 1 ? pageWide[0]! : null;
}

function Name({ answer, me }: { answer: Answer; me: Me }) {
  const t = useText();
  return answer.answeredBy.id === me.id ? <>{t('you')}</> : <bdi>{answer.answeredBy.name ?? t('former')}</bdi>;
}

function Given({ answer, me }: { answer: Answer; me: Me }) {
  const { lang } = useSettings();
  return (
    <>
      {answer.optionLabel !== null && <strong><bdi dir="auto">{answer.optionLabel}</bdi></strong>}
      {answer.notes && <p class="lines" dir="auto">{answer.notes}</p>}
      <p class="muted"><Name answer={answer} me={me} />{lang === 'ar' ? '، ' : ', '}{day(lang, answer.answeredAt)}</p>
    </>
  );
}

/** One question: its options, what was answered, and the form for those who may answer. */
export function DecisionCard({ decision, answerers, me, level, outline, onGoTo, onChange }: { decision: Decision; answerers: number | null; me: Me; level: 'h2' | 'h3'; outline?: Section[] | null | undefined; onGoTo?: ((id: string) => void) | undefined; onChange: (next: Decision) => void }) {
  const t = useText(), { lang } = useSettings(), [busy, run] = useBusy(), id = useId(), place = `${me.id} ${decision.id}`;
  const [draft, setDraft] = useState(() => draftFor(place, decision.revision)), [problem, setProblem] = useState<'offline' | 'wait' | 'failed' | 'changedMeanwhile' | 'mayNot' | 'gone' | 'secret' | null>(null);
  const [editing, setEditing] = useState(false), [history, setHistory] = useState<Answer[] | null>(null), [said, setSaid] = useState(false), card = useRef<HTMLDivElement>(null);
  const Title = level, mine = decision.agreement.find((a) => a.answeredBy.id === me.id), needed = decision.answersNeeded, open = toAnswer(decision);
  // Another wording starts over: what was chosen was chosen for the old one. The notes stay, they may be long.
  const lastRevision = useRef(decision.revision), lastSeq = useRef(decision.answerSeq);
  if (lastRevision.current !== decision.revision) {
    lastRevision.current = decision.revision;
    const next = { option: null, notes: draft.notes };
    if (next.notes) drafts.set(place, { revision: decision.revision, ...next }); else drafts.delete(place);
    setDraft(next);
    setSaid(false);
  }
  if (lastSeq.current !== decision.answerSeq) {
    lastSeq.current = decision.answerSeq;
    if (history !== null && history.length < decision.answerSeq) setHistory(null);
  }
  const write = (change: Partial<typeof draft>) => { const next = { ...draft, ...change }; drafts.set(place, { revision: decision.revision, ...next }); setDraft(next); setSaid(false); };
  const take = (next: Decision) => { onChange(next); setHistory(next.history ?? null); changed(); };
  const record = () => {
    // Before the button disables, so the focus stays at this question while sending.
    card.current?.focus();
    return run(async () => {
      setProblem(null); setSaid(false);
      try {
        const next = await call<Decision>('POST', `/decisions/${decision.id}/answers`, { revision: decision.revision, seq: decision.answerSeq, optionId: draft.option, notes: draft.notes });
        drafts.delete(place);
        setDraft(NO_DRAFT); setEditing(false); setSaid(true);
        take(next);
        // The form may be gone: the focus stays at this question.
        card.current?.focus();
      } catch (error) {
        const status = error instanceof CallError ? error.status : 0;
        if (status === 409 || status === 403 || status === 404) {
          // Shown as it is now, before answering again.
          await call<Decision>('GET', `/decisions/${decision.id}`).then((next) => { take(next); setProblem(status === 403 ? 'mayNot' : 'changedMeanwhile'); }, (e: unknown) => setProblem(e instanceof CallError && e.status === 404 ? 'gone' : problemOf(e)));
        } else setProblem(error instanceof CallError && error.code === 'secret_found' ? 'secret' : problemOf(error));
        // Where the person was, with the form still there to try again.
        card.current?.focus();
      }
    });
  };
  const loadHistory = () => { if (history === null) call<Decision>('GET', `/decisions/${decision.id}`).then((d) => setHistory(d.history ?? []), (error: unknown) => setProblem(problemOf(error))); };
  const most = Math.max(0, ...decision.options.map((o) => decision.agreement.filter((a) => a.optionId === o.id).length));
  const form = decision.mayAnswer && decision.status !== 'withdrawn' && (open || editing);
  const ready = draft.option !== null || (needed === 1 && draft.notes.trim() !== '');
  const matchedSection = decision.section
    ? outline?.find((s) => s.id === decision.section) ?? null
    : outline?.find((s) => s.id === decision.key || s.id === `s-${decision.key}`) ?? null;
  const sectionId = decision.section ?? matchedSection?.id ?? null;
  const pageBase = `/p/${decision.project}/${decision.page.slug}`;
  const bookmarkLink = (targetId: string, title: string, extraClass = '') => {
    const cls = extraClass ? `bookmark ${extraClass}` : 'bookmark';
    const content = (
      <>
        <svg class="bookmark-icon" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 2.5h8a1 1 0 0 1 1 1v10l-5-3-5 3v-10a1 1 0 0 1 1-1Z" />
        </svg>
        <span class="bookmark-text"><Fill text="jumpToSection" title={title} /></span>
      </>
    );
    return onGoTo
      ? <button type="button" class={cls} onClick={() => onGoTo(targetId)}>{content}</button>
      : <Link class={cls} to={`${pageBase}#${encodeURIComponent(targetId)}`}>{content}</Link>;
  };
  return (
    <div class="decision" ref={card} tabIndex={-1} data-status={decision.status}>
      <Title id={`${id}-q`}><bdi dir="auto" lang={decision.page.lang}>{decision.question}</bdi></Title>
      {decision.status !== 'open' && <p><span class={`status ${decision.status === 'answered' ? 'decided' : decision.status === 'stale' ? 'in_review' : ''}`}>{t(decision.status === 'answered' ? 'answered' : decision.status === 'stale' ? 'questionChanged' : 'withdrawn')}</span></p>}
      {decision.context && <p class="lines" dir="auto" lang={decision.page.lang}>{decision.context}</p>}
      {sectionId && <p class="bookmark-row">{bookmarkLink(sectionId, matchedSection ? matchedSection.title : `#${sectionId}`)}</p>}
      {open && needed > 1 && (
        <p class="muted"><span class="status in_review"><Fill text="agreeing" n={digits(lang, most)} total={digits(lang, needed)} /></span> <Fill text="mustAgree" n={digits(lang, needed)} />
          {answerers !== null && answerers < needed && <> <Fill text="tooFew" can={digits(lang, answerers)} /></>}</p>
      )}
      {decision.answer && (
        <div class="given"><p class="muted">{t(decision.status === 'answered' ? 'theAnswer' : 'oldAnswer')}</p>
          {decision.status !== 'answered' && <p class="muted"><bdi dir="auto">{decision.answer.question}</bdi></p>}
          <Given answer={decision.answer} me={me} /></div>
      )}
      <form onSubmit={(event) => { event.preventDefault(); if (ready) record(); }}>
        {(open || form) && (
          <fieldset class="opts" aria-labelledby={`${id}-q`}>
            {decision.options.map((option, i) => {
              const chose = decision.agreement.filter((a) => a.optionId === option.id);
              const optSection = option.section ?? null;
              const optMatch = optSection ? outline?.find((s) => s.id === optSection) ?? null : null;
              const labelEl = (
                <label key={optSection ? undefined : option.id} class={form ? 'opt' : 'opt fixed'}>
                  {form && <input type="radio" name={id} value={option.id} checked={draft.option === option.id} disabled={busy} onChange={() => write({ option: option.id })} />}
                  <span>
                    <strong><bdi dir="auto" lang={decision.page.lang}>{option.label}</bdi></strong>{i === 0 && <> <span class="badge">{t('recommended')}</span></>}
                    {option.detail && <span class="lines" dir="auto" lang={decision.page.lang}>{option.detail}</span>}
                    {option.cost && <span class="muted" dir="auto" lang={decision.page.lang}>{option.cost}</span>}
                    {chose.length > 0 && <span class="chose">{t('chosenBy')} {chose.map((a, k) => <span key={a.seq}>{k > 0 && (lang === 'ar' ? '، ' : ', ')}<Name answer={a} me={me} /></span>)}</span>}
                  </span>
                </label>
              );
              return optSection ? (
                <div key={option.id} class="opt-wrap">
                  {labelEl}
                  {bookmarkLink(optSection, optMatch ? optMatch.title : `#${optSection}`, 'opt-bookmark')}
                </div>
              ) : labelEl;
            })}
          </fieldset>
        )}
        {form && (
          <>
            <textarea class="field notes" rows={3} maxLength={4000} dir="auto" aria-label={t(needed > 1 ? 'notesOptional' : 'notes')} placeholder={t(needed > 1 ? 'notesOptional' : 'notes')} value={draft.notes} disabled={busy} onInput={(event) => write({ notes: event.currentTarget.value })} />
            <button class="primary" type="submit" disabled={!ready || busy}>{t(mine || editing ? 'changeAnswer' : 'record')}</button>
            {editing && <button class="plain wide" type="button" disabled={busy} onClick={() => { setEditing(false); drafts.delete(place); setDraft(NO_DRAFT); card.current?.focus(); }}>{t('cancel')}</button>}
            {decision.answerSeq === 0 && <p class="muted">{t('notRecorded')}</p>}
          </>
        )}
      </form>
      {open && !decision.mayAnswer && <p class="muted">{t('mayNot')}</p>}
      <div aria-live="polite">{said && <p class="done">{t(decision.status === 'answered' ? 'recorded' : 'recordedWaits')}</p>}</div>
      {problem && <Failure>{t(problem)}</Failure>}
      {decision.mayAnswer && decision.status === 'answered' && !editing && <button class="plain wide" onClick={() => { setSaid(false); setEditing(true); card.current?.focus(); }}>{t('changeAnswer')}</button>}
      {decision.answerSeq > 0 && (
        <details onToggle={(event) => { if (event.currentTarget.open) loadHistory(); }}>
          <summary>{t('history')}</summary>
          {history === null && <p class="muted">{t('loading')}</p>}
          <ol class="answers">{history?.map((a) => <li key={a.seq}>{a.revision !== decision.revision && <p class="muted">{t('asked')} <bdi dir="auto">{a.question}</bdi></p>}<Given answer={a} me={me} />{a.needed > 1 && <p class="muted">{t(a.decides ? 'itDecided' : 'itWaited')}</p>}</li>)}</ol>
        </details>
      )}
    </div>
  );
}

/** Compact horizontal decision dock shown at the bottom of the full-screen image viewer. */
export function ViewerDecisionBar({ decision, answerers, me, collapsed, onToggle, onChange }: {
  decision: Decision; answerers: number | null; me: Me; collapsed: boolean; onToggle: () => void; onChange: (next: Decision) => void;
}) {
  const t = useText(), { lang } = useSettings(), [busy, run] = useBusy(), id = useId(), place = `${me.id} ${decision.id}`;
  const [draft, setDraft] = useState(() => draftFor(place, decision.revision)), [problem, setProblem] = useState<'offline' | 'wait' | 'failed' | 'changedMeanwhile' | 'mayNot' | 'gone' | 'secret' | null>(null);
  const [editing, setEditing] = useState(false), [said, setSaid] = useState(false), dock = useRef<HTMLDivElement>(null);
  const mine = decision.agreement.find((a) => a.answeredBy.id === me.id), needed = decision.answersNeeded, open = toAnswer(decision);
  const lastRevision = useRef(decision.revision);
  if (lastRevision.current !== decision.revision) {
    lastRevision.current = decision.revision;
    const next = { option: null, notes: draft.notes };
    if (next.notes) drafts.set(place, { revision: decision.revision, ...next }); else drafts.delete(place);
    setDraft(next);
    setSaid(false);
  }
  const write = (change: Partial<typeof draft>) => { const next = { ...draft, ...change }; drafts.set(place, { revision: decision.revision, ...next }); setDraft(next); setSaid(false); };
  const take = (next: Decision) => { onChange(next); changed(); };
  const record = () => {
    dock.current?.focus();
    return run(async () => {
      setProblem(null); setSaid(false);
      try {
        const next = await call<Decision>('POST', `/decisions/${decision.id}/answers`, { revision: decision.revision, seq: decision.answerSeq, optionId: draft.option, notes: draft.notes });
        drafts.delete(place);
        setDraft(NO_DRAFT); setEditing(false); setSaid(true);
        take(next);
        dock.current?.focus();
      } catch (error) {
        const status = error instanceof CallError ? error.status : 0;
        if (status === 409 || status === 403 || status === 404) {
          await call<Decision>('GET', `/decisions/${decision.id}`).then((next) => { take(next); setProblem(status === 403 ? 'mayNot' : 'changedMeanwhile'); }, (e: unknown) => setProblem(e instanceof CallError && e.status === 404 ? 'gone' : problemOf(e)));
        } else setProblem(error instanceof CallError && error.code === 'secret_found' ? 'secret' : problemOf(error));
        dock.current?.focus();
      }
    });
  };
  const most = Math.max(0, ...decision.options.map((o) => decision.agreement.filter((a) => a.optionId === o.id).length));
  const form = decision.mayAnswer && decision.status !== 'withdrawn' && (open || editing);
  const ready = draft.option !== null || (needed === 1 && draft.notes.trim() !== '');
  return (
    <div class="viewer-decision" ref={dock} tabIndex={-1} data-collapsed={collapsed || undefined}>
      <div class="viewer-decision-head">
        <div class="viewer-decision-title">
          <h2 id={`${id}-q`}><bdi dir="auto" lang={decision.page.lang}>{decision.question}</bdi></h2>
          {decision.status !== 'open' && <span class={`status ${decision.status === 'answered' ? 'decided' : decision.status === 'stale' ? 'in_review' : ''}`}>{t(decision.status === 'answered' ? 'answered' : decision.status === 'stale' ? 'questionChanged' : 'withdrawn')}</span>}
          {open && needed > 1 && (
            <span class="status in_review"><Fill text="agreeing" n={digits(lang, most)} total={digits(lang, needed)} /></span>
          )}
          {open && needed > 1 && answerers !== null && answerers < needed && <span class="muted"><Fill text="tooFew" can={digits(lang, answerers)} /></span>}
        </div>
        <button type="button" class="plain viewer-decision-toggle" aria-expanded={!collapsed} onClick={onToggle}>{t(collapsed ? 'showDecision' : 'hideDecision')}</button>
      </div>
      {!collapsed && (
        <div class="viewer-decision-body">
          {decision.answer && !editing && (
            <div class="viewer-answered">
              <div class="viewer-answered-text">
                <span class="muted">{t(decision.status === 'answered' ? 'theAnswer' : 'oldAnswer')}:</span>{' '}
                {decision.answer.optionLabel !== null && <strong><bdi dir="auto">{decision.answer.optionLabel}</bdi></strong>}
                {decision.answer.notes && <span class="muted" dir="auto"> — {decision.answer.notes}</span>}
                <span class="muted"> (<Name answer={decision.answer} me={me} />{lang === 'ar' ? '، ' : ', '}{day(lang, decision.answer.answeredAt)})</span>
              </div>
              {decision.mayAnswer && decision.status === 'answered' && (
                <button type="button" class="plain" onClick={() => { setSaid(false); setEditing(true); dock.current?.focus(); }}>{t('changeAnswer')}</button>
              )}
            </div>
          )}
          {(open || form) && (
            <form class="viewer-decision-form" onSubmit={(event) => { event.preventDefault(); if (ready) record(); }}>
              <div class="viewer-opts" role="radiogroup" aria-labelledby={`${id}-q`}>
                {decision.options.map((option, i) => {
                  const chose = decision.agreement.filter((a) => a.optionId === option.id);
                  return (
                    <label key={option.id} class={form ? 'opt viewer-opt' : 'opt fixed viewer-opt'}>
                      {form && <input type="radio" name={id} value={option.id} checked={draft.option === option.id} disabled={busy} onChange={() => write({ option: option.id })} />}
                      <span>
                        <strong><bdi dir="auto" lang={decision.page.lang}>{option.label}</bdi></strong>{i === 0 && <> <span class="badge">{t('recommended')}</span></>}
                        {option.cost && <span class="muted" dir="auto" lang={decision.page.lang}>{option.cost}</span>}
                        {chose.length > 0 && <span class="chose">{t('chosenBy')} {chose.map((a, k) => <span key={a.seq}>{k > 0 && (lang === 'ar' ? '، ' : ', ')}<Name answer={a} me={me} /></span>)}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
              {form && (
                <div class="viewer-decision-actions">
                  <input type="text" class="field viewer-notes" maxLength={4000} dir="auto" aria-label={t(needed > 1 ? 'notesOptional' : 'notes')} placeholder={t(needed > 1 ? 'notesOptional' : 'notes')} value={draft.notes} disabled={busy} onInput={(event) => write({ notes: event.currentTarget.value })} />
                  <button class="primary viewer-record" type="submit" disabled={!ready || busy}>{t(mine || editing ? 'changeAnswer' : 'record')}</button>
                  {editing && <button class="plain" type="button" disabled={busy} onClick={() => { setEditing(false); drafts.delete(place); setDraft(NO_DRAFT); dock.current?.focus(); }}>{t('cancel')}</button>}
                </div>
              )}
            </form>
          )}
          {open && !decision.mayAnswer && <p class="muted viewer-decision-msg">{t('mayNot')}</p>}
          <div aria-live="polite">{said && <p class="done viewer-decision-msg">{t(decision.status === 'answered' ? 'recorded' : 'recordedWaits')}</p>}</div>
          {problem && <Failure>{t(problem)}</Failure>}
        </div>
      )}
    </div>
  );
}

/** A page's questions, beside it or in a sheet over it. */
export function DecisionList({ items, answerers, me, outline, onGoTo, onChange }: { items: Decision[]; answerers: number | null; me: Me; outline?: Section[] | null | undefined; onGoTo?: ((id: string) => void) | undefined; onChange: (next: Decision) => void }) {
  return <>{items.map((d) => <DecisionCard key={d.id} decision={d} answerers={answerers} me={me} level="h3" outline={outline} onGoTo={onGoTo} onChange={onChange} />)}</>;
}

const SHOWN = ['open', 'waiting', 'answered'] as const;

/** Every question the person may answer, over all their projects. */
export function Decisions({ search, me }: { search: string; me: Me }) {
  const t = useText(), { lang } = useSettings(), asked = new URLSearchParams(search).get('show'), show = SHOWN.find((s) => s === asked) ?? 'open';
  const [list, setList] = useState<Listed<Decision> | null>(null), [problem, setProblem] = useState<'offline' | 'wait' | 'failed' | null>(null), [tries, setTries] = useState(0), [busy, run] = useBusy(), stopped = useRef(new AbortController());
  const [projects, setProjects] = useState<string[]>([]), keptIds = useRef(new Set<string>()), loadedMore = useRef(false), liveStop = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!me.live) return;
    const stop = new AbortController();
    call<Listed<ProjectName>>('GET', '/projects', undefined, stop.signal).then((r) => setProjects(r.items.map((p) => p.slug)), () => undefined);
    return () => stop.abort();
  }, [me.live]);
  useEffect(() => {
    const stop = new AbortController();
    stopped.current = stop;
    keptIds.current.clear();
    loadedMore.current = false;
    setList(null); setProblem(null);
    call<Listed<Decision>>('GET', `/decisions?show=${show}`, undefined, stop.signal).then(setList, (error: unknown) => { if (!stop.signal.aborted) setProblem(problemOf(error)); });
    return () => { stop.abort(); liveStop.current?.abort(); };
  }, [show, tries]);
  useLiveProjects(projects.length > 0 ? projects : (list?.items.map((d) => d.project) ?? []), Boolean(me.live), (reason) => {
    liveStop.current?.abort();
    const stop = new AbortController();
    liveStop.current = stop;
    call<Listed<Decision>>('GET', `/decisions?show=${show}`, undefined, stop.signal).then((fresh) => {
      if (stop.signal.aborted) return;
      setProblem(null);
      setList((now) => {
        if (!now) return fresh;
        const freshById = new Map(fresh.items.map((d) => [d.id, d]));
        const items = [...fresh.items];
        // Keep cards the user just answered in this view so "Recorded." does not vanish under their eyes.
        if (reason !== 'manual') {
          now.items.forEach((old, idx) => {
            if (keptIds.current.has(old.id) && !freshById.has(old.id)) {
              items.splice(Math.min(idx, items.length), 0, old);
            }
          });
        } else {
          keptIds.current.clear();
        }
        let nextCursor = fresh.next;
        if (loadedMore.current) {
          const seen = new Set(items.map((d) => d.id));
          const tail = now.items.filter((d) => !seen.has(d.id));
          items.push(...tail);
          if (tail.length > 0) nextCursor = now.next;
        }
        if (decisionSignature(now.items) !== decisionSignature(items)) changed();
        return { items, next: nextCursor };
      });
    }, () => undefined);
  });
  const more = () => run(async () => {
    const { signal } = stopped.current;
    setProblem(null);
    try {
      const next = await call<Listed<Decision>>('GET', `/decisions?show=${show}&cursor=${list!.next!}`, undefined, signal);
      // One that was just answered can come again in a list by time.
      if (!signal.aborted) {
        loadedMore.current = true;
        setList((now) => ({ items: [...now!.items, ...next.items.filter((d) => !now!.items.some((o) => o.id === d.id))], next: next.next }));
      }
    } catch (error) { if (!signal.aborted) setProblem(problemOf(error)); }
  });
  const TITLES = { open: 'toAnswer', waiting: 'waiting', answered: 'answered' } as const;
  return (
    <>
      <Heading>{t('decisions')}</Heading>
      <nav class="chips" aria-label={t('decisions')}>{SHOWN.map((s) => <Link key={s} class="chip" to={s === 'open' ? '/decisions' : `/decisions?show=${s}`} current={s === show}>{t(TITLES[s])}</Link>)}</nav>
      <div aria-live="polite">
        {list === null && !problem && <p class="muted">{t('loading')}</p>}
        {list?.items.length === 0 && <div class="card empty"><p>{t(show === 'open' ? 'noOpen' : show === 'waiting' ? 'noWaiting' : 'noAnswered')}</p></div>}
      </div>
      <ul class="grid wide-cards">
        {list?.items.map((d) => (
          <li key={d.id}>
            <div class="card">
              <div class="from">
                <p class="muted"><Link to={`/p/${d.project}/${d.page.slug}`}><bdi lang={d.page.lang}>{d.page.title}</bdi></Link>{lang === 'ar' ? '، ' : ', '}<bdi>{d.projectName[lang]}</bdi></p>
                <Link class="plain as-button" to={`/p/${d.project}/${d.page.slug}${d.section ? `#${encodeURIComponent(d.section)}` : ''}`}>{t('openPage')}</Link>
              </div>
              <DecisionCard decision={d} answerers={d.answerers ?? null} me={me} level="h2" onChange={(next) => { keptIds.current.add(next.id); setList((now) => now && { ...now, items: now.items.map((o) => (o.id === next.id ? next : o)) }); }} />
            </div>
          </li>
        ))}
      </ul>
      {problem && <><Failure>{t(problem)}</Failure>{list === null && <button class="plain" onClick={() => setTries(tries + 1)}>{t('retry')}</button>}</>}
      {list?.next && <button class="plain wide" disabled={busy} onClick={more}>{t('more')}</button>}
    </>
  );
}
