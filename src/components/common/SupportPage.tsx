import React, { useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, CalendarDays, ChevronDown, GitBranch, HelpCircle, QrCode, Radio, Search, Settings2, ShieldAlert, Sparkles, UserRound, X } from '../ui/Icons';
import { HelpTopics } from '../three/HelpTopics';
import { CAMPUS_SHORT_NAME, hasCampusEmail } from '../../lib/institution';
import { useAuth } from '../../lib/authContext';
import { openSettingsSection } from './PreferencesPage';
import { GUEST_CAN, GUEST_CANNOT } from './StudentInviteCard';
import '../admin/adminPoster.css';
import './helpPoster.css';

/** Where a "go there" button leads. Each shell maps it to its own tab id. */
type Place = 'schedule' | 'live' | 'brackets' | 'fairplay' | 'reports' | 'ai' | 'settings' | 'invite';
type Tone = 'brand' | 'info' | 'violet' | 'success' | 'warning';
interface Answer { q: string; a: string; go?: Place[] }
interface Topic { id: string; label: string; short: string; tone: Tone; answers: Answer[] }

const PLACE_LABEL: Record<Place, string> = {
  schedule: 'Open Schedule', live: 'Watch live', brackets: 'Open Brackets', fairplay: 'Open Fair play', reports: 'Open Reports',
  ai: 'Ask Arena AI', settings: 'Open Settings', invite: 'Invite a friend',
};
const PLACE_ICON: Record<Place, React.ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>> = {
  schedule: CalendarDays, live: Radio, brackets: GitBranch, fairplay: ShieldAlert, reports: ShieldAlert, ai: Sparkles, settings: Settings2, invite: QrCode,
};

function topicsFor(guest: boolean, admin: boolean, canInvite: boolean): Topic[] {
  const fairPlay: Answer[] = guest ? [
    { q: 'I saw something unfair in a match. What do I do?', a: 'Guests cannot file reports. Tell the student who invited you, or any campus member, and they can send it through Fair play with a replay timestamp.' },
    { q: 'Does ArenaHub detect in-game cheats?', a: 'Partly. At organized matches staff can pair a player’s phone or PC with the Fair play check, which flags known cheat and modding tools, rooted phones and odd device settings. A flag is a reason for a referee to look, not proof. Referees make every decision.' },
  ] : [
    { q: 'How do I report a match concern?', a: 'Open Fair play, choose Submit evidence, and add the match, a replay timestamp and a link that staff can open. You need a verified account.', go: [admin ? 'reports' : 'fairplay'] },
    { q: 'Does ArenaHub detect in-game cheats?', a: 'Partly. At organized matches staff can pair a player’s phone or PC with the Fair play check, which flags known cheat and modding tools, rooted phones and odd device settings, and can record the screen. A flag is a reason for a referee to look, not proof: a private cheat that beats the game’s own anti-cheat cannot be seen from outside. Referees make every decision.', go: ['fairplay'] },
  ];
  return [
    { id: 'matches', label: 'Matches', short: 'Schedule, brackets, results', tone: 'brand', answers: [
      { q: 'Where do I find my next match?', a: 'Schedule lists every match by day with teams, time and round. Your tournament organizer sets the official times.', go: ['schedule'] },
      { q: 'Where are brackets and results?', a: 'Brackets shows each game’s published bracket with live scores. Winners move on as soon as staff save a result.', go: ['brackets'] },
      { q: 'How do I watch a match that is live?', a: 'Open the live match from Home or Match center. Live matches have a red LIVE badge; the chat sits beside the stream.', go: ['live'] },
    ] },
    { id: 'stream', label: 'Stream', short: 'Video and score delay', tone: 'info', answers: [
      { q: 'The stream is unavailable. What can I do?', a: 'Use the player’s own controls or check back in a minute. Your organizer has to attach a working stream link to the match.', go: ['live'] },
      { q: 'Why is the score behind the game?', a: 'Some broadcasts run on a short delay so the score matches the video. A “Delayed” pill on the watch page shows when this is on.' },
    ] },
    { id: 'account', label: 'Account', short: 'Profile, email, access', tone: 'violet', answers: [
      { q: 'How do I change my name or email?', a: 'Open Settings. Profile edits your name and campus; Sign-in changes your email after you confirm the new address.', go: ['settings'] },
      { q: 'I did not get the verification email.', a: 'Check spam and promotions first. The verification screen has a Resend button; links expire, so always use the newest one.' },
      { q: 'Who can open the organizer console?', a: 'Only accounts given a staff role by the project administrator, and only with a campus email. Picking a school or typing an admin-looking email never grants access.' },
    ] },
    { id: 'guests', label: 'Guests', short: 'Invites and limits', tone: 'success', answers: [
      ...(canInvite ? [{ q: 'How do I invite a friend?', a: 'Open Settings, then Invite. Show the QR, read out the 10-character code, or share the link. A new code is made every 20 minutes.', go: ['invite'] as Place[] }] : []),
      { q: 'What can invited guests do?', a: `Guests can: ${GUEST_CAN.join(', ').toLowerCase()}. Guests can’t: ${GUEST_CANNOT.join(', ').toLowerCase()}.` },
      { q: 'The invite code expired. Now what?', a: `Codes last 20 minutes. If the guest already signed up with a working code, they only need to verify their email within 7 days. Otherwise ask the ${CAMPUS_SHORT_NAME} student for their current code.` },
      { q: 'How does a guest sign up?', a: `Scan the QR or open the link, then sign up with any personal email or Google account and verify the email. ${CAMPUS_SHORT_NAME} students never need an invite.` },
    ] },
    { id: 'fairplay', label: 'Fair play', short: 'Reports and cheating', tone: 'warning', answers: fairPlay },
  ];
}

export function SupportPage({ onNavigate, inDialog = false, guest = false, admin = false }: {
  onNavigate: (tab: string) => void; inDialog?: boolean; guest?: boolean; admin?: boolean;
}) {
  const id = useId();
  const { firebaseUser, ahUser } = useAuth();
  // Same test as Settings' Invite section.
  const canInvite = !!firebaseUser?.emailVerified && ahUser?.status === 'active' && ahUser.spectatorInviteApproved !== false && hasCampusEmail(firebaseUser.email);
  const topics = useMemo(() => topicsFor(guest, admin, canInvite && !guest), [guest, admin, canInvite]);
  const [topic, setTopic] = useState(topics[0].id);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(topics[0].answers[0]?.q ?? null);
  const chips = useRef<Array<HTMLButtonElement | null>>([]);
  const blocked = new Set<Place>(guest ? ['fairplay', 'reports', 'ai', 'invite'] : []);
  const tab = (place: Place) => admin
    ? ({ schedule: 'schedule', live: 'live-stream', brackets: 'bracket-studio', fairplay: 'match-monitor', reports: 'reports', ai: 'ai-assistant', settings: 'settings', invite: 'settings' } as const)[place]
    : ({ schedule: 'schedule', live: 'current-live', brackets: 'brackets', fairplay: 'integrity', reports: 'integrity', ai: 'ai-assistant', settings: 'settings', invite: 'settings' } as const)[place];
  const label = (place: Place) => admin && place === 'live' ? 'Open Broadcast' : PLACE_LABEL[place];
  const go = (place: Place) => {
    if (place === 'invite') openSettingsSection('invite');
    onNavigate(tab(place));
  };

  const needle = query.trim().toLowerCase();
  const results = needle
    ? topics.flatMap(item => item.answers.filter(answer => `${answer.q} ${answer.a}`.toLowerCase().includes(needle)).map(answer => ({ answer, topic: item })))
    : (topics.find(item => item.id === topic) || topics[0]).answers.map(answer => ({ answer, topic: topics.find(item => item.id === topic) || topics[0] }));
  const active = topics.find(item => item.id === topic) || topics[0];
  const pick = (next: string) => {
    setTopic(next); setQuery('');
    setOpen(topics.find(item => item.id === next)?.answers[0]?.q ?? null);
  };

  const shortcuts: Place[] = (['schedule', 'live', 'brackets', 'fairplay', 'ai', canInvite && !guest ? 'invite' : 'settings'] as Place[]).filter(place => !blocked.has(place));

  return <div className={inDialog ? 'hlp is-dialog' : 'module-page adp hlp'}>
    {!inDialog && <header className="adp-head">
      <span className="adp-giant" aria-hidden="true">Help</span>
      <div className="adp-title">
        <h1>How can we <span className="is-thin">help?</span></h1>
        <p>Pick a topic or search. Every answer can take you straight there.</p>
      </div>
    </header>}

    <label className="hlp-search">
      <Search size={20} aria-hidden="true" />
      <span className="sr-only">Search help</span>
      <input type="search" value={query} onChange={event => { setQuery(event.target.value); setOpen(null); }} placeholder="Search: schedule, invite, stream…" autoComplete="off" enterKeyHint="search" />
      {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}><X size={16} aria-hidden="true" /></button>}
    </label>

    <section className="hlp-hero" aria-label="Help topics">
      {!inDialog && <HelpTopics topics={topics.map(item => ({ id: item.id, label: item.label, count: item.answers.length, tone: item.tone }))} selected={needle ? '' : topic} onSelect={pick} />}
      <div className="hlp-topics" role="tablist" aria-label="Topics" aria-orientation="vertical">
        {topics.map((item, index) => <button key={item.id} ref={node => { chips.current[index] = node; }} type="button" role="tab" id={`${id}-${item.id}`}
          aria-selected={!needle && topic === item.id} aria-controls={`${id}-answers`} tabIndex={topic === item.id ? 0 : -1} className={`hlp-topic is-${item.tone}`}
          onClick={() => pick(item.id)} onKeyDown={event => {
            if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const last = topics.length - 1;
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? last : (index + (event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : last)) % topics.length;
            pick(topics[next].id); chips.current[next]?.focus();
          }}>
          <span className="hlp-topic-n" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          <span className="hlp-topic-copy"><strong>{item.label}</strong><small>{item.short}</small></span>
          <b aria-label={`${item.answers.length} answers`}>{item.answers.length}</b>
        </button>)}
      </div>
    </section>

    <section id={`${id}-answers`} role="tabpanel" aria-labelledby={needle ? undefined : `${id}-${active.id}`} aria-label={needle ? 'Search results' : undefined} className="hlp-answers" key={needle ? 'search' : active.id}>
      <p className="hlp-answers-head" role="status">{needle ? `${results.length} ${results.length === 1 ? 'answer' : 'answers'} for “${query.trim()}”` : <><span className={`hlp-dot is-${active.tone}`} aria-hidden="true" />{active.label}</>}</p>
      {results.length ? results.map(({ answer, topic: from }) => {
        const expanded = open === answer.q;
        const actions = (answer.go || []).filter(place => !blocked.has(place));
        return <article key={answer.q} className={`hlp-card is-${from.tone}${expanded ? ' is-open' : ''}`}>
          <h3><button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : answer.q)}>
            <span>{answer.q}</span><ChevronDown size={18} aria-hidden="true" />
          </button></h3>
          <div className="hlp-card-body" hidden={!expanded}>
            <p>{answer.a}</p>
            {actions.length > 0 && <div className="hlp-card-actions">{actions.map(place => {
              const Icon = PLACE_ICON[place];
              return <button key={place} type="button" className="arena-outline" onClick={() => go(place)}><Icon size={15} aria-hidden="true" />{label(place)}<ArrowUpRight size={14} aria-hidden="true" /></button>;
            })}</div>}
          </div>
        </article>;
      }) : <div className="hlp-empty">
        <HelpCircle size={28} aria-hidden="true" />
        <p>No answer matches that yet.</p>
        {!blocked.has('ai') ? <button type="button" className="arena-primary" onClick={() => go('ai')}><Sparkles size={15} aria-hidden="true" />Ask Arena AI</button>
          : <p className="hlp-note">Ask the student who invited you, or your school’s esports committee.</p>}
      </div>}
    </section>

    <nav className="hlp-jump" aria-label="Jump to">
      <p className="hlp-jump-label">Jump to</p>
      <ul>{shortcuts.map(place => {
        const Icon = PLACE_ICON[place];
        return <li key={place}><button type="button" onClick={() => go(place)}>
          <span className="hlp-jump-icon" aria-hidden="true"><Icon size={20} /></span>
          <span>{label(place).replace(/^Open /, '')}</span>
          <ArrowUpRight size={16} aria-hidden="true" className="hlp-jump-go" />
        </button></li>;
      })}</ul>
    </nav>

    {!inDialog && <footer className="hlp-foot">
      <UserRound size={16} aria-hidden="true" />
      <p>Registration or schedule corrections go to your school’s esports committee.</p>
    </footer>}
  </div>;
}
