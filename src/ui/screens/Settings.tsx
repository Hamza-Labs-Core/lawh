import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { type Agent, call, CallError, type DeletedPage, type FailedDelivery, type Listed, type Me, type MyActiveKey, type PeopleResponse, problemOf, type ProjectName, slugifyProject, type TeamItem, type TeamsResponse, type WebhookItem } from '../api';
import { Failure, Fill, Heading, Link, useBusy, useSettings, useText } from '../app';
import { day, digits, type Key, translate } from '../i18n';
import { Account } from './Account';

type Problem = 'offline' | 'wait' | 'failed' | 'notAllowed' | 'taken' | 'agreementOff' | 'badInput' | 'keyLate' | 'secretComment' | 'teamLimitConflict';
const problemIn = (error: unknown): Problem =>
  error instanceof CallError && error.status === 403 ? 'notAllowed' : error instanceof CallError && error.code === 'secret_found' ? 'secretComment' : error instanceof CallError && error.status === 422 ? 'badInput' : problemOf(error);

/** Loads once, and again on request. */
function useLoad<T>(path: string): { data: T | null; problem: 'offline' | 'wait' | 'failed' | null; load: () => void; set: (next: T | ((prev: T | null) => T | null)) => void } {
  const [data, set] = useState<T | null>(null), [problem, setProblem] = useState<'offline' | 'wait' | 'failed' | null>(null), [tries, setTries] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    setProblem(null);
    call<T>('GET', path, undefined, stop.signal).then(set, (error: unknown) => { if (!stop.signal.aborted) setProblem(problemOf(error)); });
    return () => stop.abort();
  }, [path, tries]);
  return { data, problem, load: () => setTries((n) => n + 1), set };
}

function Loading({ problem, load }: { problem: 'offline' | 'wait' | 'failed' | null; load: () => void }) {
  const t = useText();
  return problem ? <><Failure>{t(problem)}</Failure><button class="plain" onClick={load}>{t('retry')}</button></> : <p class="muted" role="status">{t('loading')}</p>;
}

const PARTS: [path: string, title: Key, who: 'all' | 'managers' | 'teamManagers' | 'owner', need?: 'webhooks' | 'teams'][] = [
  ['/settings', 'account', 'all'], ['/settings/people', 'people', 'teamManagers', 'teams'], ['/settings/teams', 'teams', 'teamManagers', 'teams'], ['/settings/agents', 'agents', 'managers'], ['/settings/skill', 'agentSkill', 'all'], ['/settings/projects', 'projects', 'owner'], ['/settings/deleted', 'deletedPages', 'managers'], ['/settings/webhooks', 'webhooks', 'managers', 'webhooks'], ['/settings/data', 'data', 'owner'],
];

export function Settings({ path, search = '', me, onChange }: { path: string; search?: string; me: Me; onChange: () => void }) {
  const t = useText();
  const afterReset = new URLSearchParams(search).get('reset') === '1';
  const parts = PARTS.filter(([, , who, need]) => (!need || me[need]) && (who === 'all' || me.isOwner || (who === 'managers' && me.manages) || (who === 'teamManagers' && me.managesTeam)));
  const now = parts.find(([p]) => p === path) ?? parts[0]!;
  return (
    <>
      <Heading>{t('settings')}</Heading>
      <nav class="chips" aria-label={t('settings')}>{parts.map(([p, title]) => <Link key={p} class="chip" to={p} current={p === now[0]}>{t(title)}</Link>)}</nav>
      {now[0] === '/settings' && <>{afterReset && <PostResetReview />}<Account me={me} onChange={onChange} inside /></>}
      {now[0] === '/settings/people' && <People me={me} />}
      {now[0] === '/settings/teams' && <Teams me={me} />}
      {now[0] === '/settings/agents' && <Agents me={me} afterReset={afterReset} />}
      {now[0] === '/settings/skill' && <AgentSkill me={me} />}
      {now[0] === '/settings/projects' && <Projects me={me} />}
      {now[0] === '/settings/deleted' && <Deleted />}
      {now[0] === '/settings/webhooks' && <Webhooks />}
      {now[0] === '/settings/data' && <Data onChange={onChange} />}
    </>
  );
}

/** Shown after a passkey reset so every member — including a current or former manager — can review and revoke all of their own active agent keys. */
function PostResetReview({ revokedIds, onRevoked }: { revokedIds?: Readonly<Record<string, number>>; onRevoked?: (keyId: string) => void }) {
  const t = useText(), { lang } = useSettings();
  const { data, problem, load, set } = useLoad<{ items: MyActiveKey[] }>('/account/keys');
  const [busy, run] = useBusy(), [asking, setAsking] = useState<string | null>(null), [failed, setFailed] = useState<Problem | null>(null);
  const visible = data ? data.items.filter((k) => !revokedIds || !(k.id in revokedIds)) : null;
  return (
    <section class="card form" role="status">
      <p>{visible && visible.length > 0 ? t('postResetBanner') : t('postResetDone')}</p>
      {data === null && problem && <Loading problem={problem} load={load} />}
      {visible && visible.length > 0 && (
        <ul class="rows">
          {visible.map((key) => (
            <li key={key.id}>
              <div>
                <strong><bdi dir="auto">{key.agentName}</bdi>{key.label ? <> — <bdi dir="auto">{key.label}</bdi></> : null}</strong>
                <p class="muted"><Fill text="endsOn" date={day(lang, key.expiresAt)} />{lang === 'ar' ? '، ' : ', '}{key.lastUsedAt === null ? t('neverUsed') : <Fill text="lastUsed" date={day(lang, key.lastUsedAt)} />}</p>
              </div>
              {asking === key.id
                ? <div class="row"><button class="plain" disabled={busy} onClick={() => run(async () => { setFailed(null); try { await call('DELETE', `/agent-keys/${key.id}`); set((cur) => cur && { items: cur.items.filter((k) => k.id !== key.id) }); onRevoked?.(key.id); setAsking(null); } catch (error) { setFailed(problemIn(error)); } })}>{t('revokeSure')}</button><button class="plain" disabled={busy} onClick={() => setAsking(null)}>{t('cancel')}</button></div>
                : <button class="plain" disabled={busy} onClick={() => setAsking(key.id)}>{t('revoke')}</button>}
            </li>
          ))}
        </ul>
      )}
      {failed && <Failure>{t(failed)}</Failure>}
    </section>
  );
}

// ---- People

interface ReadyLink { kind: 'invite' | 'reset'; name: string; url: string; expiresAt: number }

function OneTimeLink({ ready, onDone }: { ready: ReadyLink; onDone: () => void }) {
  const t = useText(), { lang } = useSettings(), [copied, setCopied] = useState<boolean | null>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <div class="card form" ref={box} tabIndex={-1}>
      <h2>{t(ready.kind === 'invite' ? 'inviteLinkReady' : 'resetLinkReady')}</h2>
      <p><Fill text={ready.kind === 'invite' ? 'inviteLinkOnce' : 'resetLinkOnce'} name={ready.name} date={day(lang, ready.expiresAt)} /></p>
      <p class="address" dir="ltr">{ready.url}</p>
      <div aria-live="polite">{copied !== null && <p class={copied ? 'done' : 'failure'}>{t(copied ? 'copied' : 'notCopied')}</p>}</div>
      <button class="primary" onClick={() => { navigator.clipboard.writeText(ready.url).then(() => setCopied(true), () => setCopied(false)); }}>{t('copy')}</button>
      <button class="plain wide" onClick={onDone}>{t('linkSaved')}</button>
    </div>
  );
}

function People({ me }: { me: Me }) {
  const t = useText(), { lang } = useSettings(), id = useId();
  const { data, problem, load, set } = useLoad<PeopleResponse>('/people');
  const [busy, run] = useBusy(), [failed, setFailed] = useState<Problem | null>(null);
  const [inviting, setInviting] = useState(false), [readyLink, setReadyLink] = useState<ReadyLink | null>(null);
  const [inviteName, setInviteName] = useState(''), [inviteTeam, setInviteTeam] = useState(''), [inviteLevel, setInviteLevel] = useState(1);
  const [asking, setAsking] = useState<string | null>(null);
  const inviteBtn = useRef<HTMLButtonElement>(null), nameInput = useRef<HTMLInputElement>(null), wasOpen = useRef(false);
  const open = inviting || readyLink !== null;
  useEffect(() => {
    if (inviting) nameInput.current?.focus();
    else if (!open && wasOpen.current) inviteBtn.current?.focus();
    wasOpen.current = open;
  }, [inviting, open]);

  if (data === null) return <Loading problem={problem} load={load} />;
  const allowedLevels = me.isOwner ? LEVELS : ([1, 2, 3] as const);
  const chosenTeam = inviteTeam && data.teams.some((tm) => tm.id === inviteTeam) ? inviteTeam : (data.teams[0]?.id ?? '');

  const act = (what: () => Promise<void>) => run(async () => {
    setFailed(null);
    try { await what(); setAsking(null); }
    catch (error) { setFailed(problemIn(error)); }
  });

  const submitInvite = () => act(async () => {
    const res = await call<{ id: string; name: string; url: string; expiresAt: number }>('POST', '/people/invite', {
      name: inviteName.trim(),
      teamId: chosenTeam,
      level: inviteLevel,
    });
    setInviteName('');
    setInviting(false);
    setReadyLink({ kind: 'invite', name: res.name, url: res.url, expiresAt: res.expiresAt });
    load();
  });

  return (
    <>
      <p class="muted">{t('peopleHelp')}</p>
      {readyLink && <OneTimeLink ready={readyLink} onDone={() => setReadyLink(null)} />}
      {!inviting && !readyLink && (data.teams.length > 0
        ? <button ref={inviteBtn} class="primary fit" onClick={() => setInviting(true)}>{t('invitePerson')}</button>
        : <p class="muted">{t('noTeamsForInvite')}</p>)}
      {inviting && (
        <form class="card form" onSubmit={(event) => { event.preventDefault(); if (inviteName.trim() && chosenTeam) submitInvite(); }}>
          <h2>{t('invitePerson')}</h2>
          <label class="muted" for={`${id}-pn`}>{t('personName')}</label>
          <input ref={nameInput} id={`${id}-pn`} class="field" dir="auto" maxLength={80} autocomplete="off" value={inviteName} onInput={(event) => setInviteName(event.currentTarget.value)} />
          <label class="muted" for={`${id}-pt`}>{t('team')}</label>
          <select id={`${id}-pt`} class="field" value={chosenTeam} onChange={(event) => setInviteTeam(event.currentTarget.value)}>
            {data.teams.map((tm) => <option key={tm.id} value={tm.id} selected={tm.id === chosenTeam}>{tm.name}</option>)}
          </select>
          <label class="muted" for={`${id}-pl`}>{t('level')}</label>
          <select id={`${id}-pl`} class="field" value={String(inviteLevel)} onChange={(event) => setInviteLevel(Number(event.currentTarget.value))}>
            {allowedLevels.map((lvl) => <option key={lvl} value={String(lvl)} selected={lvl === inviteLevel}>{t(`level${lvl}` as Key)}</option>)}
          </select>
          {failed && <Failure>{t(failed)}</Failure>}
          <button class="primary" type="submit" disabled={!inviteName.trim() || !chosenTeam || busy}>{t('makeInvite')}</button>
          <button class="plain wide" type="button" disabled={busy} onClick={() => { setInviting(false); setFailed(null); setInviteName(''); }}>{t('cancel')}</button>
        </form>
      )}

      <section class="card form">
        <h2>{t('pendingInvites')}</h2>
        {data.invites.length === 0 && <p class="muted">{t('noPendingInvites')}</p>}
        <ul class="rows">
          {data.invites.map((inv) => (
            <li key={inv.id}>
              <div>
                <strong><bdi dir="auto">{inv.name}</bdi></strong>{' '}
                {inv.level !== null && <span class="status">{t(`level${inv.level}` as Key)}</span>}{' '}
                {inv.expired && <span class="status">{t('inviteExpired')}</span>}
                <p class="muted">
                  {inv.teamName && <><bdi dir="auto">{inv.teamName}</bdi>{lang === 'ar' ? '، ' : ', '}</>}
                  <Fill text="invitedBy" name={inv.inviter ?? t('former')} />
                  {inv.expiresAt !== null && <>{lang === 'ar' ? '، ' : ', '}<Fill text={inv.expired ? 'endedOn' : 'endsOn'} date={day(lang, inv.expiresAt)} /></>}
                </p>
              </div>
              <div class="row">
                {inv.canRenew && (
                  <button class="plain" disabled={busy} onClick={() => act(async () => {
                    const res = await call<{ url: string; expiresAt: number }>('POST', `/people/${inv.id}/invite-link`);
                    setReadyLink({ kind: 'invite', name: inv.name, url: res.url, expiresAt: res.expiresAt });
                    load();
                  })}>{t('newInviteLink')}</button>
                )}
                {inv.canCancel && (asking === `inv:${inv.id}`
                  ? <><button class="plain danger" disabled={busy} onClick={() => act(async () => { await call('DELETE', `/people/${inv.id}/invite`); load(); })}>{t('cancelInviteSure')}</button><button class="plain" disabled={busy} onClick={() => setAsking(null)}>{t('cancel')}</button></>
                  : <button class="plain" disabled={busy} onClick={() => setAsking(`inv:${inv.id}`)}>{t('cancelInvite')}</button>)}
              </div>
            </li>
          ))}
        </ul>
        {data.invitesNext && (
          <button class="plain wide" disabled={busy} onClick={() => act(async () => {
            const next = await call<PeopleResponse>('GET', `/people?invitesCursor=${encodeURIComponent(data.invitesNext!)}`);
            set((cur) => cur && {
              ...cur,
              invites: [...cur.invites, ...next.invites.filter((i) => !cur.invites.some((o) => o.id === i.id))],
              invitesNext: next.invitesNext,
            });
          })}>{t('more')}</button>
        )}
      </section>

      {me.isOwner && (
        <section class="card form">
          <h2>{t('joinedMembers')}</h2>
          {data.members.length === 0 && <p class="muted">{t('noJoinedMembers')}</p>}
          <ul class="rows">
            {data.members.map((m) => (
              <li key={m.id}>
                <div>
                  <strong><bdi dir="auto">{m.name}</bdi></strong>
                  <p class="muted">
                    {m.teams.length === 0
                      ? t('noTeamsAssigned')
                      : m.teams.map((tm, i) => <span key={tm.id}>{i > 0 && (lang === 'ar' ? '، ' : ', ')}<bdi dir="auto">{tm.name}</bdi> ({t(`level${tm.level}` as Key)})</span>)}
                  </p>
                </div>
                <div class="row">
                  {asking === `rst:${m.id}`
                    ? <><button class="plain" disabled={busy} onClick={() => act(async () => {
                      const res = await call<{ url: string; expiresAt: number }>('POST', `/people/${m.id}/reset`);
                      setReadyLink({ kind: 'reset', name: m.name, url: res.url, expiresAt: res.expiresAt });
                      load();
                    })}>{t('makeResetLinkSure')}</button><button class="plain" disabled={busy} onClick={() => setAsking(null)}>{t('cancel')}</button></>
                    : <button class="plain" disabled={busy} onClick={() => setAsking(`rst:${m.id}`)}>{t('makeResetLink')}</button>}
                  {asking === `rm:${m.id}`
                    ? <><button class="plain danger" disabled={busy} onClick={() => act(async () => { await call('DELETE', `/people/${m.id}`); load(); })}>{t('removeMemberSure')}</button><button class="plain" disabled={busy} onClick={() => setAsking(null)}>{t('cancel')}</button></>
                    : <button class="plain" disabled={busy} onClick={() => setAsking(`rm:${m.id}`)}>{t('removeMember')}</button>}
                </div>
              </li>
            ))}
          </ul>
          {data.membersNext && (
            <button class="plain wide" disabled={busy} onClick={() => act(async () => {
              const next = await call<PeopleResponse>('GET', `/people?membersCursor=${encodeURIComponent(data.membersNext!)}`);
              set((cur) => cur && {
                ...cur,
                members: [...cur.members, ...next.members.filter((m) => !cur.members.some((o) => o.id === m.id))],
                membersNext: next.membersNext,
              });
            })}>{t('more')}</button>
          )}
        </section>
      )}
      {failed && !inviting && <Failure>{t(failed)}</Failure>}
    </>
  );
}

// ---- Teams

const LEVELS = [1, 2, 3, 4] as const;

function Teams({ me }: { me: Me }) {
  const t = useText(), { data, problem, load } = useLoad<TeamsResponse>('/teams');
  const [making, setMaking] = useState(false), [name, setName] = useState(''), [busy, run] = useBusy(), [failed, setFailed] = useState<Problem | null>(null);
  const newBtn = useRef<HTMLButtonElement>(null), first = useRef<HTMLInputElement>(null), wasMaking = useRef(false), id = useId();
  useEffect(() => {
    if (making) first.current?.focus();
    else if (wasMaking.current) newBtn.current?.focus();
    wasMaking.current = making;
  }, [making]);
  if (data === null) return <Loading problem={problem} load={load} />;
  const createTeam = () => run(async () => {
    setFailed(null);
    try {
      await call('POST', '/teams', { name: name.trim() });
      setName('');
      setMaking(false);
      load();
    } catch (error) {
      setFailed(error instanceof CallError && error.status === 409 ? 'teamLimitConflict' : problemIn(error));
    }
  });
  return (
    <>
      <p class="muted">{t('teamsHelp')}</p>
      {me.isOwner && !making && <button ref={newBtn} class="primary fit" onClick={() => setMaking(true)}>{t('newTeam')}</button>}
      {me.isOwner && making && (
        <form class="card form" onSubmit={(event) => { event.preventDefault(); if (name.trim()) createTeam(); }}>
          <h2>{t('newTeam')}</h2>
          <label class="muted" for={`${id}-tn`}>{t('teamName')}</label>
          <input ref={first} id={`${id}-tn`} class="field" dir="auto" maxLength={60} autocomplete="off" value={name} onInput={(event) => setName(event.currentTarget.value)} />
          {failed && <Failure>{t(failed)}</Failure>}
          <button class="primary" type="submit" disabled={!name.trim() || busy}>{t('save')}</button>
          <button class="plain wide" type="button" disabled={busy} onClick={() => { setMaking(false); setFailed(null); setName(''); }}>{t('cancel')}</button>
        </form>
      )}
      {data.items.length === 0 && <div class="card empty"><p>{t('noTeams')}</p></div>}
      <ul class="grid wide-cards">
        {data.items.map((team) => (
          <li key={team.id}>
            <TeamCard me={me} team={team} availableMembers={data.availableMembers} availableProjects={data.availableProjects} onChanged={load} />
          </li>
        ))}
      </ul>
    </>
  );
}

function TeamCard({
  me,
  team,
  availableMembers,
  availableProjects,
  onChanged,
}: {
  me: Me;
  team: TeamItem;
  availableMembers: { id: string; name: string }[];
  availableProjects: ProjectName[];
  onChanged: () => void;
}) {
  const t = useText(), { lang } = useSettings(), id = useId(), [busy, run] = useBusy(), [problem, setProblem] = useState<Problem | null>(null);
  const [renaming, setRenaming] = useState(false), [draftName, setDraftName] = useState(team.name);
  const [askingDelete, setAskingDelete] = useState(false);
  const memberIdsInTeam = new Set(team.members.map((m) => m.id));
  const addableMembers = availableMembers.filter((m) => !memberIdsInTeam.has(m.id));
  const projectSlugsInTeam = new Set(team.projects.map((p) => p.slug));
  const addableProjects = availableProjects.filter((p) => !projectSlugsInTeam.has(p.slug));
  const [pickedMember, setPickedMember] = useState('');
  const [pickedLevel, setPickedLevel] = useState(1);
  const [pickedProject, setPickedProject] = useState('');

  const allowedLevels = me.isOwner ? LEVELS : ([1, 2, 3] as const);
  const chosenMember = pickedMember && addableMembers.some((m) => m.id === pickedMember) ? pickedMember : (addableMembers[0]?.id ?? '');
  const chosenProject = pickedProject && addableProjects.some((p) => p.slug === pickedProject) ? pickedProject : (addableProjects[0]?.slug ?? '');

  const act = (what: () => Promise<void>) => run(async () => {
    setProblem(null);
    try {
      await what();
      onChanged();
    } catch (error) {
      setProblem(error instanceof CallError && error.status === 409 ? 'teamLimitConflict' : problemIn(error));
    }
  });

  return (
    <section class="card form">
      {renaming ? (
        <form class="form" onSubmit={(event) => { event.preventDefault(); if (draftName.trim()) act(async () => { await call('PATCH', `/teams/${team.id}`, { name: draftName.trim() }); setRenaming(false); }); }}>
          <label class="muted" for={`${id}-rn`}>{t('teamName')}</label>
          <input id={`${id}-rn`} class="field" dir="auto" maxLength={60} value={draftName} onInput={(event) => setDraftName(event.currentTarget.value)} />
          <div class="row">
            <button class="primary" type="submit" disabled={!draftName.trim() || busy}>{t('save')}</button>
            <button class="plain" type="button" disabled={busy} onClick={() => { setRenaming(false); setDraftName(team.name); }}>{t('cancel')}</button>
          </div>
        </form>
      ) : (
        <div class="row">
          <h2><bdi dir="auto">{team.name}</bdi></h2>
          {me.isOwner && <button class="plain" disabled={busy} onClick={() => { setDraftName(team.name); setRenaming(true); }}>{t('rename')}</button>}
        </div>
      )}

      <h3>{t('teamProjects')}</h3>
      {team.projects.length === 0 && <p class="muted">{t('noTeamProjects')}</p>}
      <ul class="rows">
        {team.projects.map((p) => (
          <li key={p.slug}>
            <span><bdi>{p.name[lang]}</bdi> <span class="muted" dir="ltr">({p.slug})</span></span>
            {me.isOwner && <button class="plain" disabled={busy} onClick={() => act(() => call('DELETE', `/teams/${team.id}/projects/${p.slug}`))}>{t('remove')}</button>}
          </li>
        ))}
      </ul>
      {me.isOwner && addableProjects.length > 0 && (
        <form class="row" onSubmit={(event) => { event.preventDefault(); if (chosenProject) act(() => call('POST', `/teams/${team.id}/projects`, { project: chosenProject })); }}>
          <select class="field" aria-label={t('addProjectToTeam')} value={chosenProject} onChange={(event) => setPickedProject(event.currentTarget.value)}>
            {addableProjects.map((p) => <option key={p.slug} value={p.slug} selected={p.slug === chosenProject}>{p.name[lang]}</option>)}
          </select>
          <button class="plain" type="submit" disabled={!chosenProject || busy}>{t('addProjectToTeam')}</button>
        </form>
      )}

      <h3>{t('teamMembers')}</h3>
      {team.members.length === 0 && <p class="muted">{t('noTeamMembers')}</p>}
      <ul class="rows">
        {team.members.map((m) => {
          const canEdit = me.isOwner || m.level < 4;
          return (
            <li key={m.id}>
              <strong><bdi dir="auto">{m.name ?? t('former')}</bdi></strong>
              {canEdit ? (
                <div class="row">
                  <select
                    class="field"
                    aria-label={`${m.name ?? t('former')} ${t('level')}`}
                    value={String(m.level)}
                    disabled={busy}
                    onChange={(event) => act(() => call('PATCH', `/teams/${team.id}/members/${m.id}`, { level: Number(event.currentTarget.value) }))}
                  >
                    {allowedLevels.map((lvl) => <option key={lvl} value={String(lvl)} selected={lvl === m.level}>{t(`level${lvl}` as Key)}</option>)}
                  </select>
                  <button class="plain" disabled={busy} onClick={() => act(() => call('DELETE', `/teams/${team.id}/members/${m.id}`))}>{t('remove')}</button>
                </div>
              ) : (
                <span class="status">{t(`level${m.level}` as Key)}</span>
              )}
            </li>
          );
        })}
      </ul>
      {addableMembers.length > 0 && (
        <form class="row" onSubmit={(event) => { event.preventDefault(); if (chosenMember) act(() => call('POST', `/teams/${team.id}/members`, { memberId: chosenMember, level: pickedLevel })); }}>
          <select class="field" aria-label={t('member')} value={chosenMember} onChange={(event) => setPickedMember(event.currentTarget.value)}>
            {addableMembers.map((m) => <option key={m.id} value={m.id} selected={m.id === chosenMember}>{m.name}</option>)}
          </select>
          <select class="field" aria-label={t('level')} value={String(pickedLevel)} onChange={(event) => setPickedLevel(Number(event.currentTarget.value))}>
            {allowedLevels.map((lvl) => <option key={lvl} value={String(lvl)} selected={lvl === pickedLevel}>{t(`level${lvl}` as Key)}</option>)}
          </select>
          <button class="plain" type="submit" disabled={!chosenMember || busy}>{t('addMember')}</button>
        </form>
      )}

      {problem && <Failure>{t(problem)}</Failure>}
      {me.isOwner && (askingDelete ? (
        <div class="row">
          <button class="plain danger" disabled={busy} onClick={() => act(() => call('DELETE', `/teams/${team.id}`))}>{t('deleteTeamSure')}</button>
          <button class="plain" disabled={busy} onClick={() => setAskingDelete(false)}>{t('cancel')}</button>
        </div>
      ) : (
        <button class="plain wide" disabled={busy} onClick={() => setAskingDelete(true)}>{t('deleteTeam')}</button>
      ))}
    </section>
  );
}

// ---- Agents and keys

const SCOPES = ['pages:read', 'pages:write', 'decisions:read', 'comments:read', 'comments:write'] as const;
const b64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

function Agents({ me, afterReset = false }: { me: Me; afterReset?: boolean }) {
  const t = useText(), { data, problem, load, set } = useLoad<Listed<Agent>>('/agents'), [making, setMaking] = useState(false), [made, setMade] = useState<string | null>(null);
  const [busy, run] = useBusy(), [moreFailed, setMoreFailed] = useState<Problem | null>(null), [revoked, setRevoked] = useState<Record<string, number>>({});
  const newKey = useRef<HTMLButtonElement>(null), wasOpen = useRef(false), open = making || made !== null;
  useEffect(() => { if (!open && wasOpen.current) newKey.current?.focus(); wasOpen.current = open; }, [open]);
  const markRevoked = (id: string) => {
    const at = Date.now();
    setRevoked((prev) => (id in prev ? prev : { ...prev, [id]: at }));
    set((now) => now && { ...now, items: now.items.map((a) => ({ ...a, keys: a.keys.map((k) => (k.id === id ? { ...k, revokedAt: k.revokedAt ?? at } : k)) })) });
  };
  const off = (agent: Agent, value: boolean) => call('PUT', `/agents/${agent.id}/off`, { off: value }).then(() => set((now) => now && { ...now, items: now.items.map((a) => (a.id === agent.id ? { ...a, disabledAt: value ? Date.now() : null } : a)) }));
  const revoke = (id: string) => call('DELETE', `/agent-keys/${id}`).then(() => markRevoked(id));
  const takeOver = (agent: Agent) => call<{ id: string; name: string }>('POST', `/agents/${agent.id}/take-over`).then(() => load());
  const items = data ? data.items.map((a) => ({ ...a, keys: a.keys.map((k) => (k.id in revoked && k.revokedAt === null ? { ...k, revokedAt: revoked[k.id]! } : k)) })) : null;
  return (
    <>
      {afterReset && <PostResetReview revokedIds={revoked} onRevoked={markRevoked} />}
      {items === null ? (
        <Loading problem={problem} load={load} />
      ) : (
        <>
          {made !== null && <NewKey secret={made} onDone={() => setMade(null)} />}
          {making && <MakeKey me={me} agents={items.filter((a) => a.isMine !== false)} onCancel={() => setMaking(false)} onMade={(secret) => { setMaking(false); setMade(secret); load(); }} />}
          {!making && made === null && (
            <div class="row skill-actions">
              <button ref={newKey} class="primary fit" onClick={() => setMaking(true)}>{t('newKey')}</button>
              <Link class="plain as-button" to="/settings/skill">{t('agentSkill')}</Link>
              <Link class="plain as-button" to="/connect">{t('connectTitle')}</Link>
            </div>
          )}
          <p class="muted">{t('newKeyHelp')}</p>
          {items.length === 0 && <div class="card empty"><p>{t('noAgents')}</p></div>}
          <ul class="grid wide-cards">{items.map((agent) => <li key={agent.id}><AgentCard me={me} agent={agent} off={off} revoke={revoke} takeOver={takeOver} /></li>)}</ul>
          {moreFailed && <Failure>{t(moreFailed)}</Failure>}
          {data?.next && <button class="plain wide" disabled={busy} onClick={() => run(async () => {
            setMoreFailed(null);
            try {
              const next = await call<Listed<Agent>>('GET', `/agents?cursor=${encodeURIComponent(data.next!)}`);
              set((now) => now && { items: [...now.items, ...next.items], next: next.next });
            } catch (error) { setMoreFailed(problemIn(error)); }
          })}>{t('more')}</button>}
        </>
      )}
    </>
  );
}

function AgentCard({ me, agent, off, revoke, takeOver }: { me: Me; agent: Agent; off: (agent: Agent, value: boolean) => Promise<void>; revoke: (id: string) => Promise<void>; takeOver: (agent: Agent) => Promise<void> }) {
  const t = useText(), { lang } = useSettings(), [busy, run] = useBusy(), [problem, setProblem] = useState<Problem | null>(null), [asking, setAsking] = useState<string | null>(null);
  const act = (what: () => Promise<void>) => run(async () => { setProblem(null); try { await what(); setAsking(null); } catch (error) { setProblem(problemIn(error)); } });
  const label = agent.owner && agent.isMine === false ? `${agent.name} (${agent.owner.name ?? t('former')})` : agent.name;
  return (
    <section class="card">
      <h2><bdi dir="auto">{label}</bdi>{agent.disabledAt !== null && <> <span class="status">{t('agentOff')}</span></>}</h2>
      {agent.keys.length === 0 && <p class="muted">{t('noKeys')}</p>}
      <ul class="rows">
        {agent.keys.map((key) => {
          const over = key.expiresAt <= Date.now(), dead = key.revokedAt !== null || over;
          return (
            <li key={key.id} data-dead={dead}>
              <div>
                <strong><bdi dir="auto">{key.label ?? t('noLabel')}</bdi></strong> {key.revokedAt !== null ? <span class="status">{t('revoked')}</span> : over && <span class="status">{t('ended')}</span>}
                <p class="muted">{key.allProjects ? t('allProjects') : key.projects.map((p, i) => <span key={p.slug}>{i > 0 && (lang === 'ar' ? '، ' : ', ')}<bdi>{p.name[lang]}</bdi></span>)}</p>
                <p class="muted">{key.scopes.map((s) => t(`scope ${s}` as Key)).join(lang === 'ar' ? '، ' : ', ')}</p>
                <p class="muted"><Fill text={over ? 'endedOn' : 'endsOn'} date={day(lang, key.expiresAt)} />{lang === 'ar' ? '، ' : ', '}{key.lastUsedAt === null ? t('neverUsed') : <Fill text="lastUsed" date={day(lang, key.lastUsedAt)} />}</p>
              </div>
              {!dead && (asking === key.id
                ? <div class="row"><button class="plain" disabled={busy} onClick={() => act(() => revoke(key.id))}>{t('revokeSure')}</button><button class="plain" disabled={busy} onClick={() => setAsking(null)}>{t('cancel')}</button></div>
                : <button class="plain" onClick={() => setAsking(key.id)}>{t('revoke')}</button>)}
            </li>
          );
        })}
      </ul>
      {problem && <Failure>{t(problem)}</Failure>}
      <button class="plain wide" disabled={busy} onClick={() => act(() => off(agent, agent.disabledAt === null))}>{t(agent.disabledAt === null ? 'turnAgentOff' : 'turnAgentOn')}</button>
      {me.isOwner && agent.isMine === false && (asking === 'takeover'
        ? <div class="row"><button class="plain" disabled={busy} onClick={() => act(() => takeOver(agent))}>{t('takeOverAgentSure')}</button><button class="plain" disabled={busy} onClick={() => setAsking(null)}>{t('cancel')}</button></div>
        : <button class="plain wide" disabled={busy} onClick={() => setAsking('takeover')}>{t('takeOverAgent')}</button>)}
    </section>
  );
}

/** The browser makes the secret and tells the server only its hash: it is shown here, once, and nowhere else. */
function MakeKey({ me, agents, onCancel, onMade }: { me: Me; agents: Agent[]; onCancel: () => void; onMade: (secret: string) => void }) {
  const t = useText(), { lang } = useSettings(), id = useId(), first = useRef<HTMLInputElement>(null), { data: projects, problem: projectsProblem, load } = useLoad<Listed<ProjectName & { level: number }>>('/projects'), [busy, run] = useBusy(), [problem, setProblem] = useState<Problem | null>(null);
  const [agent, setAgent] = useState(''), [label, setLabel] = useState(''), [days, setDays] = useState(90), [all, setAll] = useState(false), [chosen, setChosen] = useState<string[]>([]), [scopes, setScopes] = useState<string[]>([...SCOPES]);
  useEffect(() => first.current?.focus(), []);
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const ready = agent.trim() !== '' && scopes.length > 0 && (all || chosen.length > 0);
  const make = () => run(async () => {
    setProblem(null);
    try {
      const secret = b64(crypto.getRandomValues(new Uint8Array(32)));
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))), (b) => b.toString(16).padStart(2, '0')).join('');
      const { id: keyId } = await call<{ id: string }>('POST', '/agent-keys', { agent, secretSha256: hash, scopes, projects: all ? 'all' : chosen, days, ...(label.trim() && { label }) });
      onMade(`lawh_${keyId}_${secret}`);
    } catch (error) { setProblem(error instanceof CallError && error.status === 409 ? 'keyLate' : problemIn(error)); }
  });
  return (
    <form class="card form" onSubmit={(event) => { event.preventDefault(); if (ready) make(); }}>
      <h2>{t('newKey')}</h2>
      <label class="muted" for={`${id}-a`}>{t('agentName')}</label>
      <input ref={first} id={`${id}-a`} class="field" dir="auto" maxLength={60} list={`${id}-names`} autocomplete="off" value={agent} onInput={(event) => setAgent(event.currentTarget.value)} />
      <datalist id={`${id}-names`}>{agents.map((a) => <option key={a.id} value={a.name} />)}</datalist>
      <label class="muted" for={`${id}-l`}>{t('keyLabel')}</label>
      <input id={`${id}-l`} class="field" dir="auto" maxLength={60} autocomplete="off" value={label} onInput={(event) => setLabel(event.currentTarget.value)} />
      <label class="muted" for={`${id}-d`}>{t('keyDays')}</label>
      <select id={`${id}-d`} class="field" value={String(days)} onChange={(event) => setDays(Number(event.currentTarget.value))}>{[7, 30, 90, 180, 365].map((n) => <option key={n} value={String(n)} selected={n === days}>{digits(lang, n)}</option>)}</select>
      <fieldset class="checks"><legend class="muted">{t('projects')}</legend>
        {projects === null && <Loading problem={projectsProblem} load={load} />}
        {me.isOwner && <label class="check"><input type="checkbox" checked={all} onChange={() => setAll(!all)} /><span>{t('allProjects')}</span></label>}
        {!all && projects?.items.filter((p) => p.level >= 4).map((p) => <label key={p.slug} class="check"><input type="checkbox" checked={chosen.includes(p.slug)} onChange={() => setChosen(toggle(chosen, p.slug))} /><bdi>{p.name[lang]}</bdi></label>)}
      </fieldset>
      <fieldset class="checks"><legend class="muted">{t('may')}</legend>
        {SCOPES.map((s) => <label key={s} class="check"><input type="checkbox" checked={scopes.includes(s)} onChange={() => setScopes(toggle(scopes, s))} /><span>{t(`scope ${s}` as Key)}</span></label>)}
      </fieldset>
      <p class="muted">{t('keyLimits')}</p>
      {problem && <Failure>{t(problem)}</Failure>}
      <button class="primary" type="submit" disabled={!ready || busy}>{t('makeKey')}</button>
      <button class="plain wide" type="button" disabled={busy} onClick={onCancel}>{t('cancel')}</button>
    </form>
  );
}

function NewKey({ secret, onDone }: { secret: string; onDone: () => void }) {
  const t = useText(), [copied, setCopied] = useState<boolean | null>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <div class="card form" ref={box} tabIndex={-1}>
      <h2>{t('keyMade')}</h2>
      <p>{t('keyOnce')}</p>
      <p class="address" dir="ltr">{secret}</p>
      <p class="muted" dir="ltr">LAWH_URL={location.origin}</p>
      <div aria-live="polite">{copied !== null && <p class={copied ? 'done' : 'failure'}>{t(copied ? 'copied' : 'notCopied')}</p>}</div>
      <button class="primary" onClick={() => { navigator.clipboard.writeText(secret).then(() => setCopied(true), () => setCopied(false)); }}>{t('copy')}</button>
      <button class="plain wide" onClick={onDone}>{t('keySaved')}</button>
    </div>
  );
}

// ---- Agent skill setup

function AgentSkill({ me }: { me: Me }) {
  const t = useText(), { lang } = useSettings();
  const [copiedId, setCopiedId] = useState<{ id: string; ok: boolean } | null>(null);
  const origin = location.origin;
  const skillUrl = `${origin}/connect.md`;
  const cliUrl = `${origin}/lawh.mjs`;
  const connectUrl = `${origin}/connect`;
  const promptText = `Read ${skillUrl} and connect to this Lawh copy.`;
  const installCmd = [
    'mkdir -p ~/.agents/skills/lawh/scripts',
    `curl -fsSL "${skillUrl}" -o ~/.agents/skills/lawh/SKILL.md`,
    `curl -fsSL "${cliUrl}" -o ~/.agents/skills/lawh/scripts/lawh.mjs && chmod +x ~/.agents/skills/lawh/scripts/lawh.mjs`,
  ].join('\n');
  const cliCmd = [
    `curl -fsSL "${cliUrl}" -o lawh.mjs && chmod +x lawh.mjs`,
    `node lawh.mjs connect "${origin}" --client claude`,
  ].join('\n');

  const copyText = (id: string, value: string) => {
    navigator.clipboard.writeText(value).then(
      () => setCopiedId({ id, ok: true }),
      () => setCopiedId({ id, ok: false }),
    );
  };

  const links: { id: string; title: Key; help: Key; url: string; action: 'external' | 'download' | 'spa'; href: string; actionLabel: Key }[] = [
    { id: 'doc', title: 'skillDocName', help: 'skillDocHelp', url: skillUrl, action: 'external', href: '/connect.md', actionLabel: 'open' },
    { id: 'cli', title: 'skillCliName', help: 'skillCliHelp', url: cliUrl, action: 'download', href: '/lawh.mjs', actionLabel: 'download' },
    { id: 'connect', title: 'skillConnectName', help: 'skillConnectHelp', url: connectUrl, action: 'spa', href: '/connect', actionLabel: 'open' },
  ];

  const blocks: { id: string; title: Key; help?: Key; value: string }[] = [
    { id: 'prompt', title: 'skillPromptLabel', help: 'skillPromptHelp', value: promptText },
    { id: 'install', title: 'skillInstallLabel', value: installCmd },
    { id: 'terminal', title: 'skillCliLabel', value: cliCmd },
  ];

  return (
    <>
      <p class="muted">{t('agentSkillHelp')}</p>
      {!me.isOwner && !me.manages && <p class="muted">{t('agentSkillManagersNote')}</p>}

      <section class="card form">
        <h2>{t('skillLinksTitle')}</h2>
        <ul class="rows">
          {links.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{t(item.title)}</strong>
                <p class="muted">{t(item.help)}</p>
                <p class="address cmd" dir="ltr">{item.url}</p>
                <div aria-live="polite">
                  {copiedId?.id === item.id && <p class={copiedId.ok ? 'done' : 'failure'}>{t(copiedId.ok ? 'copied' : 'notCopied')}</p>}
                </div>
              </div>
              <div class="row">
                {item.action === 'spa' ? (
                  <Link class="plain as-button" to={item.href}>{t(item.actionLabel)}</Link>
                ) : item.action === 'download' ? (
                  <a class="plain as-button" href={item.href} download="lawh.mjs">{t(item.actionLabel)}</a>
                ) : (
                  <a class="plain as-button" href={item.href} target="_blank" rel="noopener">{t(item.actionLabel)}</a>
                )}
                <button
                  type="button"
                  class="plain"
                  aria-label={translate(lang, 'copyNamed', { name: t(item.title) })}
                  onClick={() => copyText(item.id, item.url)}
                >{t('copy')}</button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section class="card form">
        <h2>{t('skillQuickTitle')}</h2>
        {blocks.map((block) => (
          <div class="skill-block" key={block.id}>
            <h3>{t(block.title)}</h3>
            {block.help && <p class="muted">{t(block.help)}</p>}
            <pre class="address cmd" dir="ltr" lang={lang === 'ar' ? 'en' : undefined}>{block.value}</pre>
            <div aria-live="polite">
              {copiedId?.id === block.id && <p class={copiedId.ok ? 'done' : 'failure'}>{t(copiedId.ok ? 'copied' : 'notCopied')}</p>}
            </div>
            <button
              type="button"
              class="plain"
              aria-label={translate(lang, 'copyNamed', { name: t(block.title) })}
              onClick={() => copyText(block.id, block.value)}
            >{t('copy')}</button>
          </div>
        ))}
      </section>
    </>
  );
}

// ---- Projects

function Projects({ me }: { me: Me }) {
  const t = useText(), { data, problem, load, set } = useLoad<Listed<ProjectName>>('/projects');
  const seq = useRef(0), itemEpoch = useRef<Record<string, number>>({});
  if (data === null) return <Loading problem={problem} load={load} />;
  // Only merge the opened project's own item, and only if no newer refresh or save has already updated that slug.
  const onSynced = (slug: string, startedSeq: number, fresh: ProjectName | undefined) => {
    if (!fresh || (itemEpoch.current[slug] ?? 0) > startedSeq) return;
    itemEpoch.current[slug] = startedSeq;
    set((now) => now && { ...now, items: now.items.map((o) => (o.slug === slug ? { ...o, ...fresh } : o)) });
  };
  return (
    <>
      <ProjectForm me={me} onSave={async (slug, payload) => { const made = await call<ProjectName>('POST', '/projects', { slug, ...payload }); itemEpoch.current[slug] = ++seq.current; set((now) => now && { ...now, items: [...now.items, made] }); dispatchEvent(new Event('lawh:projects')); }} />
      <ul class="grid wide-cards">
        {data.items.map((p) => (
          <li key={p.slug}>
            <ProjectForm
              me={me}
              project={p}
              nextSeq={() => ++seq.current}
              onSynced={onSynced}
              onSave={async (slug, payload) => {
                const next = await call<ProjectName>('PATCH', `/projects/${slug}`, payload);
                itemEpoch.current[slug] = ++seq.current;
                set((now) => now && { ...now, items: now.items.map((o) => (o.slug === slug ? { ...o, ...next } : o)) });
                dispatchEvent(new Event('lawh:projects'));
              }}
            />
          </li>
        ))}
      </ul>
      {data.items.length === 0 && <p class="muted">{t('noProjectsYet')}</p>}
    </>
  );
}

const AGREEMENT_OPTIONS = [1, 2, 3, 4, 5] as const;

function ProjectForm({ me, project, nextSeq, onSynced, onSave }: { me: Me; project?: ProjectName; nextSeq?: () => number; onSynced?: (slug: string, startedSeq: number, fresh: ProjectName | undefined) => void; onSave: (slug: string, payload: { name?: { en: string; ar: string }; answersNeeded?: number }) => Promise<void> }) {
  const t = useText(), { lang } = useSettings(), id = useId(), [busy, run] = useBusy(), [problem, setProblem] = useState<Problem | null>(null), [done, setDone] = useState(false), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), first = useRef<HTMLInputElement>(null), wasOpen = useRef(false);
  const [refreshState, setRefreshState] = useState<'ready' | 'loading' | 'error'>('ready'), [refreshTry, setRefreshTry] = useState(0);
  const [slug, setSlug] = useState(project?.slug ?? ''), [name, setName] = useState(project ? project.name[lang] : '');
  const currentNeeded = project?.answersNeeded ?? 1;
  const [needed, setNeeded] = useState(currentNeeded);
  const touched = useRef({ name: false, slug: false, needed: false });
  useEffect(() => {
    if (!project) return;
    if (!open || !touched.current.name) setName(project.name[lang]);
    if (!open || !touched.current.needed) setNeeded(project.answersNeeded ?? 1);
  }, [open, lang, project?.name.en, project?.name.ar, project?.answersNeeded]);
  // Each open project editor runs its own abortable GET /projects so canceling/reopening or opening another card never clears this form's loading guard, and a failed GET keeps Save locked with a visible error.
  useEffect(() => {
    if (!open || !project || !onSynced || !nextSeq) { setRefreshState('ready'); return; }
    const stop = new AbortController();
    const startedSeq = nextSeq();
    setRefreshState('loading');
    setProblem(null);
    call<Listed<ProjectName>>('GET', '/projects', undefined, stop.signal).then(
      (fresh) => {
        if (stop.signal.aborted) return;
        onSynced(project.slug, startedSeq, fresh.items.find((o) => o.slug === project.slug));
        setRefreshState('ready');
      },
      (error: unknown) => {
        if (stop.signal.aborted) return;
        setRefreshState('error');
        setProblem(problemIn(error));
      },
    );
    return () => stop.abort();
  }, [open, project?.slug, refreshTry]);
  useEffect(() => { if (open) first.current?.focus(); else if (wasOpen.current) box.current?.focus(); wasOpen.current = open; }, [open]);
  const trimmedName = name.trim();
  const nameChanged = !project || (touched.current.name && trimmedName !== project.name[lang]);
  const neededChanged = Boolean(project && me.teams && needed !== currentNeeded);
  const changed = nameChanged || neededChanged;
  const ready = /^[a-z0-9][a-z0-9-]{0,79}$/.test(slug) && trimmedName !== '' && changed && refreshState === 'ready';
  const save = () => run(async () => {
    if (refreshState !== 'ready') return;
    setProblem(null); setDone(false);
    const payload: { name?: { en: string; ar: string }; answersNeeded?: number } = {};
    if (nameChanged) payload.name = { en: trimmedName, ar: trimmedName };
    if (neededChanged) payload.answersNeeded = needed;
    try { await onSave(slug, payload); setDone(true); setOpen(false); if (!project) { setSlug(''); setName(''); touched.current = { name: false, slug: false, needed: false }; } } catch (error) { setProblem(error instanceof CallError && error.status === 409 ? (project ? 'agreementOff' : 'taken') : problemIn(error)); }
  });
  const tooFew = project !== undefined && currentNeeded > 1 && project.answerers !== undefined && project.answerers < currentNeeded;
  if (!open) {
    return (
      <div ref={box} tabIndex={-1} class={project ? 'card' : 'form-closed'}>
        {project ? (
          <>
            <h2><bdi>{project.name[lang]}</bdi></h2>
            <p class="muted" dir="ltr">{project.slug}</p>
            {currentNeeded > 1 && <p class="muted"><Fill text="agreementCount" n={digits(lang, currentNeeded)} /></p>}
            {tooFew && <p class="failure"><Fill text="needsMoreAnswerers" n={digits(lang, currentNeeded)} can={digits(lang, project.answerers!)} /></p>}
            <button class="plain wide" onClick={() => {
              touched.current = { name: false, slug: false, needed: false };
              setName(project.name[lang]); setNeeded(currentNeeded);
              setRefreshState('loading');
              setOpen(true); setDone(false);
            }}>{t('rename')}</button>
          </>
        ) : <button class="primary fit" onClick={() => { touched.current = { name: false, slug: false, needed: false }; setOpen(true); setDone(false); }}>{t('newProject')}</button>}
        <div aria-live="polite">{done && <p class="done">{t('saved')}</p>}</div>
      </div>
    );
  }
  return (
    <form class="card form" onSubmit={(event) => { event.preventDefault(); if (ready) save(); }}>
      <h2>{project ? <bdi>{project.name[lang]}</bdi> : t('newProject')}</h2>
      <label class="muted" for={`${id}-n`}>{t('projectName')}</label>
      <input
        ref={first}
        id={`${id}-n`}
        class="field"
        dir="auto"
        maxLength={80}
        autocomplete="off"
        value={name}
        onInput={(event) => {
          const next = event.currentTarget.value;
          touched.current.name = true;
          setName(next);
          if (!project && !touched.current.slug) setSlug(slugifyProject(next));
        }}
      />
      {!project && (
        <>
          <label class="muted" for={`${id}-s`}>{t('slug')}</label>
          <input id={`${id}-s`} class="field" dir="ltr" maxLength={80} autocomplete="off" autocapitalize="none" value={slug} onInput={(event) => { touched.current.slug = true; setSlug(event.currentTarget.value.toLowerCase()); }} />
          <p class="muted">{t('slugHelp')}</p>
        </>
      )}
      {project && me.teams && (
        <>
          <label class="muted" for={`${id}-a`}>{t('agreementNeeded')}</label>
          <select id={`${id}-a`} class="field" value={String(needed)} onChange={(event) => { touched.current.needed = true; setNeeded(Number(event.currentTarget.value)); }}>
            {AGREEMENT_OPTIONS.map((n) => <option key={n} value={String(n)} selected={n === needed}>{digits(lang, n)}</option>)}
          </select>
          <p class="muted">{t('agreementHelp')}</p>
          {needed > 1 && project.answerers !== undefined && project.answerers < needed && (
            <p class="failure"><Fill text="needsMoreAnswerers" n={digits(lang, needed)} can={digits(lang, project.answerers)} /></p>
          )}
        </>
      )}
      {project && !me.teams && <p class="muted">{t('agreementOff')}</p>}
      {problem && <Failure>{t(problem)}</Failure>}
      {refreshState === 'error' && <button class="plain" type="button" onClick={() => setRefreshTry((n) => n + 1)}>{t('retry')}</button>}
      <button class="primary" type="submit" disabled={!ready || busy}>{t('save')}</button>
      <button class="plain wide" type="button" disabled={busy} onClick={() => { setOpen(false); setProblem(null); setSlug(project?.slug ?? ''); setName(project ? project.name[lang] : ''); setNeeded(currentNeeded); touched.current = { name: false, slug: false, needed: false }; }}>{t('cancel')}</button>
    </form>
  );
}

// ---- Deleted pages

function Deleted() {
  const t = useText(), { lang } = useSettings(), { data, problem, load, set } = useLoad<Listed<DeletedPage>>('/deleted'), [busy, run] = useBusy(), [failed, setFailed] = useState<Problem | null>(null), [back, setBack] = useState<{ project: string; slug: string; title: string } | null>(null);
  if (data === null) return <Loading problem={problem} load={load} />;
  const act = (what: () => Promise<void>) => run(async () => { setFailed(null); try { await what(); } catch (error) { setFailed(problemIn(error)); } });
  return (
    <>
      <p class="muted">{t('deletedHelp')}</p>
      <div aria-live="polite">{back && <p class="done"><Fill text="restored" title={back.title} /> <Link class="text" to={`/p/${back.project}/${back.slug}`}>{t('open')}</Link></p>}</div>
      {data.items.length === 0 && <div class="card empty"><p>{t('noDeleted')}</p></div>}
      <ul class="rows card-rows">
        {data.items.map((p) => (
          <li key={p.id} class="card">
            <div><strong><bdi lang={p.lang}>{p.title}</bdi></strong><p class="muted"><bdi>{p.project.name[lang]}</bdi>{lang === 'ar' ? '، ' : ', '}<Fill text="goneOn" date={day(lang, p.purgedAfter)} /></p></div>
            <button class="plain" disabled={busy} onClick={() => act(async () => { const made = await call<{ project: string; slug: string }>('POST', `/deleted/${p.id}/restore`); set((now) => now && { ...now, items: now.items.filter((o) => o.id !== p.id) }); setBack({ ...made, title: p.title }); dispatchEvent(new Event('lawh:decisions')); })}>{t('restore')}</button>
          </li>
        ))}
      </ul>
      {failed && <Failure>{t(failed)}</Failure>}
      {data.next && <button class="plain wide" disabled={busy} onClick={() => act(async () => { const next = await call<Listed<DeletedPage>>('GET', `/deleted?cursor=${data.next!}`); set((now) => now && { items: [...now.items, ...next.items], next: next.next }); })}>{t('more')}</button>}
    </>
  );
}

// ---- Webhooks

const EVENTS = ['page.published', 'page.status', 'decision.answered', 'decision.vote', 'decision.stale', 'comment.created', 'comment.resolved'] as const;

function Webhooks() {
  const t = useText(), { lang } = useSettings(), { data, problem, load, set } = useLoad<{ hosts: string[]; items: WebhookItem[]; failed: FailedDelivery[] }>('/webhooks');
  const [making, setMaking] = useState(false), [secret, setSecret] = useState<string | null>(null), [resent, setResent] = useState(false);
  const [busy, run] = useBusy(), [failed, setFailed] = useState<Problem | null>(null), [asking, setAsking] = useState<string | null>(null);
  const newBtn = useRef<HTMLButtonElement>(null), wasOpen = useRef(false), open = making || secret !== null;
  const statusRef = useRef<HTMLDivElement>(null), failedListRef = useRef<HTMLUListElement>(null), resendFocus = useRef<number | null>(null);
  useEffect(() => { if (!open && wasOpen.current) newBtn.current?.focus(); wasOpen.current = open; }, [open]);
  useEffect(() => {
    if (resendFocus.current === null || !data) return;
    const idx = resendFocus.current;
    resendFocus.current = null;
    const buttons = failedListRef.current?.querySelectorAll<HTMLButtonElement>('button');
    if (buttons && buttons.length > 0) buttons[Math.min(idx, buttons.length - 1)]?.focus();
    else statusRef.current?.focus();
  }, [data?.failed.length]);
  if (data === null) return <Loading problem={problem} load={load} />;
  const act = (what: () => Promise<void>) => run(async () => { setFailed(null); setResent(false); try { await what(); setAsking(null); } catch (error) { setFailed(problemIn(error)); } });
  return (
    <>
      <p class="muted">{t('webhooksHelp')}</p>
      {secret !== null && <NewSecret secret={secret} onDone={() => setSecret(null)} />}
      {making && <MakeWebhook hosts={data.hosts} onCancel={() => setMaking(false)} onMade={(nextSecret) => { setMaking(false); setSecret(nextSecret); load(); }} />}
      {!making && secret === null && (data.hosts.length > 0
        ? <button ref={newBtn} class="primary fit" onClick={() => setMaking(true)}>{t('newWebhook')}</button>
        : <p class="muted">{t('noAllowedHosts')}</p>)}
      {data.items.length === 0 && <div class="card empty"><p>{t('noWebhooks')}</p></div>}
      <ul class="grid wide-cards">
        {data.items.map((w) => (
          <li key={w.id} class="card">
            <h2><bdi>{w.project.name[lang]}</bdi> <span class={w.enabled ? 'status decided' : 'status'}>{t(w.enabled ? 'webhookOn' : 'webhookOff')}</span></h2>
            <p class="address" dir="ltr">{w.url}</p>
            <p class="muted">{w.eventTypes.map((e) => t(`event ${e}` as Key)).join(lang === 'ar' ? '، ' : ', ')}</p>
            <p class="muted"><Fill text="createdBy" name={w.createdBy ?? t('formerMember')} />{lang === 'ar' ? '، ' : ', '}{day(lang, w.createdAt)}</p>
            <div class="row">
              <button class="plain" disabled={busy} onClick={() => act(async () => {
                await call('PATCH', `/webhooks/${w.id}`, { enabled: !w.enabled });
                set((now) => now && { ...now, items: now.items.map((o) => (o.id === w.id ? { ...o, enabled: !w.enabled } : o)) });
              })}>{t(w.enabled ? 'pauseWebhook' : 'resumeWebhook')}</button>
              {asking === w.id
                ? <><button class="plain danger" disabled={busy} onClick={() => act(async () => {
                  await call('DELETE', `/webhooks/${w.id}`);
                  set((now) => now && { ...now, items: now.items.filter((o) => o.id !== w.id), failed: now.failed.filter((f) => f.webhookId !== w.id) });
                })}>{t('deleteWebhookSure')}</button><button class="plain" disabled={busy} onClick={() => setAsking(null)}>{t('cancel')}</button></>
                : <button class="plain" disabled={busy} onClick={() => setAsking(w.id)}>{t('deleteWebhook')}</button>}
            </div>
          </li>
        ))}
      </ul>
      <div ref={statusRef} tabIndex={-1} aria-live="polite">{resent && <p class="done">{t('resent')}</p>}</div>
      {data.failed.length > 0 && (
        <section class="card form">
          <h2>{t('failedDeliveries')}</h2>
          <ul class="rows" ref={failedListRef}>
            {data.failed.map((f, index) => (
              <li key={`${f.webhookId}:${f.eventSeq}`}>
                <div>
                  <strong>{t(`event ${f.eventType}` as Key)}</strong>
                  <p class="muted"><bdi>{f.project.name[lang]}</bdi>{lang === 'ar' ? '، ' : ', '}{f.lastCode === null ? t('networkError') : <Fill text="httpCode" code={digits(lang, f.lastCode)} />}{lang === 'ar' ? '، ' : ', '}{day(lang, f.updatedAt)}</p>
                </div>
                <button class="plain" disabled={busy} onClick={() => act(async () => {
                  await call('POST', `/webhooks/${f.webhookId}/deliveries/${f.eventSeq}/resend`);
                  resendFocus.current = index;
                  set((now) => now && { ...now, failed: now.failed.filter((o) => !(o.webhookId === f.webhookId && o.eventSeq === f.eventSeq)) });
                  setResent(true);
                })}>{t('resend')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {failed && <Failure>{t(failed)}</Failure>}
    </>
  );
}

function MakeWebhook({ hosts, onCancel, onMade }: { hosts: string[]; onCancel: () => void; onMade: (secret: string) => void }) {
  const t = useText(), { lang } = useSettings(), id = useId(), first = useRef<HTMLInputElement>(null);
  const { data: projects, problem: projectsProblem, load } = useLoad<Listed<ProjectName & { level: number }>>('/projects');
  const [busy, run] = useBusy(), [problem, setProblem] = useState<Problem | null>(null);
  const [project, setProject] = useState(''), [url, setUrl] = useState(''), [events, setEvents] = useState<string[]>([...EVENTS]);
  useEffect(() => first.current?.focus(), []);
  const managed = projects?.items.filter((p) => p.level >= 4) ?? [];
  const chosenProject = project || managed[0]?.slug || '';
  const toggle = (value: string) => setEvents((list) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]));
  const ready = chosenProject !== '' && url.trim().startsWith('https://') && events.length > 0;
  const save = () => run(async () => {
    setProblem(null);
    try {
      const made = await call<{ secret: string }>('POST', '/webhooks', { project: chosenProject, url: url.trim(), eventTypes: events });
      onMade(made.secret);
    } catch (error) { setProblem(problemIn(error)); }
  });
  return (
    <form class="card form" onSubmit={(event) => { event.preventDefault(); if (ready) save(); }}>
      <h2>{t('newWebhook')}</h2>
      {projects === null && <Loading problem={projectsProblem} load={load} />}
      {managed.length > 0 && (
        <>
          <label class="muted" for={`${id}-p`}>{t('projects')}</label>
          <select id={`${id}-p`} class="field" value={chosenProject} onChange={(event) => setProject(event.currentTarget.value)}>
            {managed.map((p) => <option key={p.slug} value={p.slug} selected={p.slug === chosenProject}>{p.name[lang]}</option>)}
          </select>
        </>
      )}
      <label class="muted" for={`${id}-u`}>{t('webhookUrl')}</label>
      <input ref={first} id={`${id}-u`} class="field" dir="ltr" maxLength={500} placeholder={`https://${hosts[0] ?? 'hooks.example.com'}/lawh`} autocomplete="off" value={url} onInput={(event) => setUrl(event.currentTarget.value)} />
      <p class="muted" dir="ltr">{hosts.join(', ')}</p>
      <fieldset class="checks"><legend class="muted">{t('webhookEvents')}</legend>
        {EVENTS.map((e) => <label key={e} class="check"><input type="checkbox" checked={events.includes(e)} onChange={() => toggle(e)} /><span>{t(`event ${e}` as Key)}</span></label>)}
      </fieldset>
      {problem && <Failure>{t(problem)}</Failure>}
      <button class="primary" type="submit" disabled={!ready || busy}>{t('save')}</button>
      <button class="plain wide" type="button" disabled={busy} onClick={onCancel}>{t('cancel')}</button>
    </form>
  );
}

function NewSecret({ secret, onDone }: { secret: string; onDone: () => void }) {
  const t = useText(), [copied, setCopied] = useState<boolean | null>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <div class="card form" ref={box} tabIndex={-1}>
      <h2>{t('webhookSecret')}</h2>
      <p>{t('webhookSecretOnce')}</p>
      <p class="address" dir="ltr">{secret}</p>
      <div aria-live="polite">{copied !== null && <p class={copied ? 'done' : 'failure'}>{t(copied ? 'copied' : 'notCopied')}</p>}</div>
      <button class="primary" onClick={() => { navigator.clipboard.writeText(secret).then(() => setCopied(true), () => setCopied(false)); }}>{t('copy')}</button>
      <button class="plain wide" onClick={onDone}>{t('keySaved')}</button>
    </div>
  );
}

// ---- What the copy keeps, and taking it along

const KEEP = [null, 100, 50, 20, 10, 5, 1] as const;

function ConfirmDialog({ title, message, confirmLabel, busy, returnTo, onConfirm, onClose }: { title: string; message: string; confirmLabel: string; busy: boolean; returnTo: HTMLElement | null; onConfirm: () => void; onClose: () => void }) {
  const t = useText(), dialog = useRef<HTMLDialogElement>(null), cancelBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    cancelBtn.current?.focus();
    return () => { if (returnTo?.isConnected) returnTo.focus(); };
  }, []);
  return (
    <dialog ref={dialog} tabIndex={-1} aria-label={title} onClose={onClose} onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }}>
      <div class="dialog">
        <h2>{title}</h2>
        <p class="failure">{message}</p>
        <div class="row">
          <button ref={cancelBtn} class="plain" type="button" disabled={busy} onClick={onClose}>{t('cancel')}</button>
          <button class="plain danger" type="button" disabled={busy} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </dialog>
  );
}

function Data({ onChange }: { onChange: () => void }) {
  const t = useText(), { lang } = useSettings(), id = useId(), { data, problem, load, set } = useLoad<{ retention: number | null; webhooks: boolean; webhookHosts: string[]; teams: boolean; live: boolean; publicSite?: boolean }>('/settings'), [busy, run] = useBusy(), [failed, setFailed] = useState<Problem | null>(null), [choice, setChoice] = useState<string | null>(null), [done, setDone] = useState(false);
  const [hostsDraft, setHostsDraft] = useState<string | null>(null), [hostsDone, setHostsDone] = useState(false);
  const [teamsOffFrom, setTeamsOffFrom] = useState<HTMLElement | null>(null);
  const [parts, setParts] = useState<{ after: string; last: string; files: number; bytes: number }[] | null>(null);
  if (data === null) return <Loading problem={problem} load={load} />;
  const act = (what: () => Promise<void>) => run(async () => { setFailed(null); setDone(false); setHostsDone(false); try { await what(); } catch (error) { setFailed(problemIn(error)); } });
  const now = data.retention === null ? '' : String(data.retention), value = choice ?? now, options = [...new Set([...KEEP, data.retention])];
  const hostsText = hostsDraft ?? data.webhookHosts.join('\n');
  // Fewer than now: versions go for good, so it is asked.
  const fewer = value !== '' && (now === '' || Number(value) < Number(now));
  return (
    <>
      <section class="card form">
        <h2>{t('teamsSwitchTitle')}</h2>
        <p class="muted">{t(data.teams ? 'teamsSwitchOn' : 'teamsSwitchOff')}</p>
        {data.teams ? (
          <button class="plain wide" disabled={busy} aria-haspopup="dialog" onClick={(event) => setTeamsOffFrom(event.currentTarget)}>{t('turnTeamsOff')}</button>
        ) : (
          <button class="plain wide" disabled={busy} onClick={() => act(async () => {
            const next = await call<{ teams: boolean }>('PUT', '/switches/teams', { on: true });
            set((cur) => cur && { ...cur, teams: next.teams });
            onChange();
          })}>{t('turnTeamsOn')}</button>
        )}
      </section>
      {teamsOffFrom && (
        <ConfirmDialog
          title={t('turnTeamsOff')}
          message={t('turnTeamsOffWarn')}
          confirmLabel={t('turnTeamsOffSure')}
          busy={busy}
          returnTo={teamsOffFrom}
          onClose={() => setTeamsOffFrom(null)}
          onConfirm={() => act(async () => {
            const next = await call<{ teams: boolean }>('PUT', '/switches/teams', { on: false });
            set((cur) => cur && { ...cur, teams: next.teams });
            setTeamsOffFrom(null);
            onChange();
          })}
        />
      )}
      <section class="card form">
        <h2>{t('retention')}</h2>
        <label class="muted" for={id}>{t('retentionHelp')}</label>
        <select id={id} class="field" value={value} onChange={(event) => { setChoice(event.currentTarget.value); setDone(false); }}>{options.map((n) => <option key={String(n)} value={n === null ? '' : String(n)} selected={value === (n === null ? '' : String(n))}>{n === null ? t('keepAll') : digits(lang, n)}</option>)}</select>
        {value !== now && fewer && <p class="failure">{t('retentionWarn')}</p>}
        <div aria-live="polite">{done && <p class="done">{t('saved')}</p>}</div>
        <button class="primary" disabled={busy || value === now} onClick={() => act(async () => { const next = await call<{ retention: number | null }>('PUT', '/settings/retention', { keep: value === '' ? null : Number(value) }); set((cur) => cur && { ...cur, retention: next.retention }); setChoice(null); setDone(true); })}>{t('save')}</button>
      </section>
      <section class="card form">
        <h2>{t('publicSite')}</h2>
        <p class="muted">{t('publicSiteHelp')}</p>
        <p>{t(data.publicSite ? 'publicSiteOn' : 'publicSiteOff')}</p>
        <button class="plain wide" disabled={busy} onClick={() => act(async () => {
          const next = await call<{ publicSite: boolean }>('PUT', '/switches/public-site', { on: !data.publicSite });
          set((cur) => cur && { ...cur, publicSite: next.publicSite });
          onChange();
        })}>{t(data.publicSite ? 'turnPublicSiteOff' : 'turnPublicSiteOn')}</button>
        {data.publicSite && <a class="plain as-button" href="/?public=1" target="_blank" rel="noopener noreferrer">{t('previewPublicSite')}</a>}
      </section>
      <section class="card form">
        <h2>{t('livePings')}</h2>
        <p class="muted">{t('livePingsHelp')}</p>
        <p>{t(data.live ? 'livePingsOn' : 'livePingsOff')}</p>
        <button class="plain wide" disabled={busy} onClick={() => act(async () => {
          const next = await call<{ live: boolean }>('PUT', '/switches/live', { on: !data.live });
          set((cur) => cur && { ...cur, live: next.live });
          onChange();
        })}>{t(data.live ? 'turnLiveOff' : 'turnLiveOn')}</button>
      </section>
      <section class="card form">
        <h2>{t('webhooks')}</h2>
        <p class="muted">{t('webhooksHelp')}</p>
        <p>{t(data.webhooks ? 'webhooksOn' : 'webhooksOff')}</p>
        <button class="plain wide" disabled={busy} onClick={() => act(async () => {
          const next = await call<{ webhooks: boolean }>('PUT', '/switches/webhooks', { on: !data.webhooks });
          set((cur) => cur && { ...cur, webhooks: next.webhooks });
          onChange();
        })}>{t(data.webhooks ? 'turnWebhooksOff' : 'turnWebhooksOn')}</button>
        <label class="muted" for={`${id}-h`}>{t('allowedHosts')}</label>
        <textarea id={`${id}-h`} class="field notes" dir="ltr" value={hostsText} onInput={(event) => { setHostsDraft(event.currentTarget.value); setHostsDone(false); }} />
        <p class="muted">{t('allowedHostsHelp')}</p>
        <div aria-live="polite">{hostsDone && <p class="done">{t('saved')}</p>}</div>
        <button class="primary" disabled={busy || hostsDraft === null} onClick={() => act(async () => {
          const list = hostsText.split(/[\n,\s]+/).map((s) => s.trim()).filter(Boolean);
          const next = await call<{ webhookHosts: string[] }>('PUT', '/settings/webhook-hosts', { hosts: list });
          set((cur) => cur && { ...cur, webhookHosts: next.webhookHosts });
          setHostsDraft(null);
          setHostsDone(true);
        })}>{t('save')}</button>
      </section>
      <section class="card form">
        <h2>{t('export')}</h2>
        <p class="muted">{t('exportHelp')}</p>
        <a class="primary as-button" href="/app-api/export/rows" download onClick={(event) => {
          event.preventDefault();
          void act(async () => {
            const { url } = await call<{ url: string }>('POST', '/export/ticket', { kind: 'rows' });
            location.assign(url);
          });
        }}>{t('exportRows')}</a>
        {parts === null && <button class="plain wide" disabled={busy} onClick={() => act(async () => { setParts((await call<{ parts: typeof parts }>('GET', '/export')).parts); })}>{t('exportFiles')}</button>}
        {parts?.length === 0 && <p class="muted">{t('noFiles')}</p>}
        <ul class="rows">
          {parts?.map((p, i) => <li key={p.after}><span><Fill text="part" n={digits(lang, i + 1)} total={digits(lang, parts.length)} /> <span class="muted"><Fill text="partSize" files={digits(lang, p.files)} size={digits(lang, (p.bytes / 1_000_000).toFixed(1))} /></span></span><a class="plain as-button" href={`/app-api/export/files?after=${p.after}&last=${p.last}&part=${i + 1}`} download onClick={(event) => {
            event.preventDefault();
            void act(async () => {
              const { url } = await call<{ url: string }>('POST', '/export/ticket', { kind: 'files', after: p.after, last: p.last, part: String(i + 1) });
              location.assign(url);
            });
          }}>{t('download')}</a></li>)}
        </ul>
      </section>
      {failed && <Failure>{t(failed)}</Failure>}
    </>
  );
}
