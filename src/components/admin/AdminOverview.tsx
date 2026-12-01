import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionTemplate, useMotionValue, useSpring, useTransform } from 'motion/react';
import type { AuditLogItem, BracketDraft, ContentReport, Match, User } from '../../lib/types';
import { bracketScheduleLabel, manilaToday, scheduleDate, timeOrder } from '../../lib/calendar';
import { publicationGameKey } from '../../lib/bracketPublication';
import { FAIR_PLAY_GAMES } from '../../lib/fairPlayGames';
import { firestoreService } from '../../lib/firestore';
import { downloadSchedule, scheduleCSV } from '../../lib/exportUtils';
import { isWatchableLiveMatch } from '../../lib/streamUtils';
import { ROLE_LABEL, buildSystemLog, countdown, isBye, mapTotals, matchMap, matchup, shortGame, startsAt, summarizeUsers, type Tone } from '../../lib/adminInsights';
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, ChevronRight, Clock, Flag, GitBranch, Plus, QrCode, Radio, Users } from '../ui/Icons';
import { GameArtworkTiles } from '../common/GameArtworkTiles';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';
import { errorMessage } from '../../lib/errors';
import { MatchMap, TILE_WORD } from '../three/MatchMap';
import { LogList, useNow } from './SystemLog';
import { useMutedCategories } from '../../lib/logFeed';
import { useCalm } from '../../lib/useCalm';
import { matchName } from '../../lib/matchName';
import './adminPoster.css';
import './adminOverview.css';
import './overviewPoster.css';

type Entry = { bracket: BracketDraft; match: Match };
type Props = {
  brackets: BracketDraft[];
  auditLogs: AuditLogItem[];
  users: User[];
  reports: ContentReport[];
  onOpenBracketStudio: (id?: string) => void;
  onOpenLiveStreamManager: (bracketId: string, matchId?: string) => void;
  /** An admin tab ID. */
  onNavigate: (tab: string) => void;
};

type Attention = { id: string; tone: Tone; title: string; action: string; run: () => void };

/** A match counts as late this many minutes after its published start time. */
const LATE_AFTER = 10 * 60_000;
const EASE = [0.16, 1, 0.3, 1] as const;

const manila = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', ...options });
const shortTeam = (name?: string) => name || 'Awaiting team';

function dayWord(at: number, now: number) {
  const day = manilaToday(new Date(at));
  if (day === manilaToday(new Date(now))) return 'Today';
  if (day === manilaToday(new Date(now + 86_400_000))) return 'Tomorrow';
  if (day === manilaToday(new Date(now - 86_400_000))) return 'Yesterday';
  return manila(at, { weekday: 'short', month: 'short', day: 'numeric' });
}

function gameArt(bracket: BracketDraft) {
  return FAIR_PLAY_GAMES.find(game => `game-${game.id}` === publicationGameKey(bracket))?.image;
}

/**
 * Admin Overview in the poster language of Home and the other admin pages (adminPoster.css): one heavy headline,
 * an "On air" poster card for the live match with one-tap scoring, big counting numbers, a ticker, then numbered
 * chapters: the 3D event map beside each bracket's progress, the timeline of what starts next, and recent activity.
 * Anything that needs the organizer sits in one strip under the title, and disappears when there is nothing to do.
 */
export function AdminOverview({ brackets, auditLogs, users, reports, onOpenBracketStudio, onOpenLiveStreamManager, onNavigate }: Props) {
  const { showToast } = useToast();
  const calm = useCalm();
  const now = useNow(15_000);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [matchId, setMatchId] = useState('');
  const [sharing, setSharing] = useState(false);
  const [query, setQuery] = useState('');
  const [scheduleGame, setScheduleGame] = useState('');
  const [includePending, setIncludePending] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [focusLane, setFocusLane] = useState<string | null>(null);

  const entries = brackets.flatMap(bracket => bracket.matches.filter(match => !isBye(match)).map(match => ({ bracket, match })));
  const live = entries.filter(({ match }) => match.status === 'live');
  const scheduled = entries.filter(({ match }) => scheduleDate(match.scheduledDate || '') && timeOrder(match.scheduledTime || '') !== 9999)
    .sort((a, b) => (scheduleDate(a.match.scheduledDate) || '').localeCompare(scheduleDate(b.match.scheduledDate) || '')
      || timeOrder(a.match.scheduledTime) - timeOrder(b.match.scheduledTime));
  const scheduledIds = new Set(scheduled.map(({ match }) => match.id));
  // Waiting to start, in start order. A match whose time has passed is "late", not "coming up".
  const waiting = scheduled.filter(({ match }) => ['upcoming', 'pre-match'].includes(match.status))
    .map(entry => ({ ...entry, at: startsAt(entry.match) ?? Infinity }));
  const late = waiting.filter(entry => entry.at < now - LATE_AFTER);
  const upcoming = waiting.filter(entry => entry.at >= now - LATE_AFTER)
    // Decided matchups first; "Awaiting team vs Awaiting team" slots only lead when nothing else is scheduled.
    .sort((a, b) => Number(!(a.match.team1 && a.match.team2)) - Number(!(b.match.team1 && b.match.team2)) || a.at - b.at);
  const timeline = [...late.slice(-3), ...upcoming].slice(0, 6);
  const scheduleEntries = includePending ? [...scheduled, ...entries.filter(({ match }) => !scheduledIds.has(match.id))] : scheduled;
  const gameBrackets = brackets.filter(bracket => !scheduleGame || publicationGameKey(bracket) === `game-${scheduleGame}`);
  const filtered = scheduleEntries.filter(({ bracket, match }) => gameBrackets.includes(bracket)
    && `${bracket.gameName} ${bracket.title} ${match.matchNumber} ${matchName(match)} ${match.roundName} ${matchup(match)}`.toLowerCase().includes(query.trim().toLowerCase()));
  const selected = entries.find(({ match }) => match.id === matchId);
  const exportMatches = filtered.map(({ match }) => match);
  const exportContext = new Map(filtered.map(({ match, bracket }) => [match.id, bracket]));

  const lanes = useMemo(() => matchMap(brackets), [brackets]);
  const totals = mapTotals(lanes);
  const people = useMemo(() => summarizeUsers(users, now), [users, now]);
  const [mutedLog] = useMutedCategories();
  const log = useMemo(() => buildSystemLog({ auditLogs, users, reports, brackets }).filter(entry => !mutedLog.includes(entry.category)), [auditLogs, users, reports, brackets, mutedLog]);
  const openReports = reports.filter(report => report.status === 'open').length;
  const noBroadcast = live.filter(({ match }) => !isWatchableLiveMatch(match));
  const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
  const openSchedule = (pending = false) => { if (pending) setIncludePending(true); setScheduleOpen(true); };

  const attention: Attention[] = [
    openReports && { id: 'reports', tone: 'danger', title: `${plural(openReports, 'report')} to review`, action: 'Review', run: () => onNavigate('reports') },
    noBroadcast.length && { id: 'broadcast', tone: 'live', title: `${plural(noBroadcast.length, 'live match', 'live matches')} not on air`, action: 'Connect', run: () => onOpenLiveStreamManager(noBroadcast[0].bracket.id, noBroadcast[0].match.id) },
    totals.alert && { id: 'alert', tone: 'warning', title: `${plural(totals.alert, 'match', 'matches')} on hold`, action: 'Open', run: () => onOpenBracketStudio() },
    late.length && { id: 'late', tone: 'warning', title: `${plural(late.length, 'match', 'matches')} past start time`, action: 'Reschedule', run: () => openSchedule() },
    people.suspended && { id: 'suspended', tone: 'warning', title: `${plural(people.suspended, 'suspended account')}`, action: 'Review', run: () => onNavigate('users') },
    totals.pending && { id: 'times', tone: 'info', title: `${plural(totals.pending, 'match', 'matches')} without a time`, action: 'Set times', run: () => openSchedule(true) },
  ].filter(Boolean) as Attention[];

  /** One game win, saved straight to the live bracket (as Bracket Studio's Live board does); a series win completes the match. */
  async function addWin(id: string, side: 'team1' | 'team2') {
    const entry = entries.find(item => item.match.id === id);
    const match = entry?.match;
    if (scoring || !entry || !match || match.status !== 'live' || !match.team1 || !match.team2) return;
    setScoring(true);
    try {
      const saved = await firestoreService.savePublishedMatchResult(entry.bracket.id, match.id,
        match.score.team1Score + Number(side === 'team1'), match.score.team2Score + Number(side === 'team2'));
      const after = saved.matches.find(item => item.id === match.id);
      const winner = after?.status === 'completed' ? [after.team1, after.team2].find(team => team?.id === after.winnerId) : undefined;
      showToast(winner ? `${winner.name} wins the series.` : 'Score published.', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Could not update the score.'), 'error');
    } finally {
      setScoring(false);
    }
  }

  function matchRow({ match, bracket }: Entry) {
    return <button type="button" className="organizer-row" key={match.id} onClick={() => { setScheduleOpen(false); setMatchId(match.id); }}>
      <GameImage bracket={bracket} />
      <span className="organizer-row-label"><strong>{matchup(match)}</strong><small>{bracket.gameName} · {bracket.title} · {match.roundName}</small></span>
      <span className="organizer-row-meta"><small>{bracketScheduleLabel(match)}</small></span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>;
  }

  const next = upcoming[0];
  const stats: { id: string; label: string; value: number; note: string; tone: Tone; icon: typeof Radio; run: () => void }[] = [
    { id: 'live', label: 'Live', value: live.length, note: live.length ? `${live.length - noBroadcast.length} on air` : 'Nothing live', tone: live.length ? 'live' : 'neutral', icon: Radio, run: () => live[0] ? setMatchId(live[0].match.id) : openSchedule() },
    { id: 'next', label: 'Up next', value: upcoming.length, note: next && next.at !== Infinity ? `First ${countdown(next.at, now)}` : 'Nothing scheduled', tone: 'info', icon: CalendarDays, run: () => openSchedule() },
    { id: 'reports', label: 'Reports', value: openReports, note: openReports ? 'Waiting for you' : 'Queue is clear', tone: openReports ? 'danger' : 'success', icon: Flag, run: () => onNavigate('reports') },
    { id: 'users', label: 'Users', value: people.total, note: people.newThisWeek ? `${people.newThisWeek} new this week` : `${people.active} active`, tone: 'violet', icon: Users, run: () => onNavigate('users') },
  ];
  const playable = entries.length;
  const ticker = [...live, ...upcoming].slice(0, 10);
  let chapter = 0;

  return <div className={`organizer-home ov-page adp ovp${calm ? ' is-calm' : ''}`}>
    <header className="adp-head ovp-head">
      <span className="adp-giant" aria-hidden="true">{live.length ? 'Live' : 'Today'}</span>
      <div className="adp-title">
        <h1>Overview</h1>
        <p className="ovp-clock"><span>{manila(now, { weekday: 'long', month: 'long', day: 'numeric' })}</span><b>{manila(now, { hour: 'numeric', minute: '2-digit' })}</b><span>Manila</span></p>
      </div>
      <div className="adp-head-actions">
        <button type="button" className="arena-outline" onClick={() => openSchedule()}><CalendarDays size={17} aria-hidden="true" /> Schedule</button>
        <button type="button" className="arena-outline" onClick={() => setSharing(true)}><QrCode size={17} aria-hidden="true" /> Share viewer QR</button>
      </div>
    </header>

    <section className="ovp-needs" aria-label="Needs you">
      {attention.length ? <>
        <span className="ovp-needs-label"><AlertTriangle size={16} aria-hidden="true" /> Needs you</span>
        <ul>{attention.map((item, i) => <motion.li key={item.id} className={`is-${item.tone}`}
          initial={calm ? false : { opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.06, duration: 0.5, ease: EASE }}>
          <button type="button" className="ovp-need" onClick={item.run}><span className="adp-dot" aria-hidden="true" />{item.title}<b>{item.action}<ArrowRight size={14} aria-hidden="true" /></b></button>
        </motion.li>)}</ul>
      </> : <p className="ovp-clear"><CheckCircle2 size={18} aria-hidden="true" /> All clear. Nothing is waiting for you.</p>}
    </section>

    <section className="ovp-hero" aria-label="Right now">
      <OnAir live={live} next={next} now={now} calm={calm} scoring={scoring}
        onWin={addWin} onOpen={id => setMatchId(id)} onDesk={onOpenLiveStreamManager} onBrackets={() => onOpenBracketStudio()} />
      <div className="ovp-stats">
        <motion.button type="button" className="ovp-stat is-brand is-wide" onClick={() => onOpenBracketStudio()}
          initial={calm ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1, duration: 0.6, ease: EASE }}>
          <span className="ovp-stat-label"><GitBranch size={16} aria-hidden="true" /> Matches played</span>
          <strong><CountUp value={totals.done} calm={calm} /><i>/{playable}</i></strong>
          <span className="ovp-meter" aria-hidden="true">
            <motion.span className="is-done" initial={calm ? false : { width: 0 }} animate={{ width: `${playable ? (totals.done / playable) * 100 : 0}%` }} transition={{ delay: 0.4, duration: 1.2, ease: EASE }} />
            <motion.span className="is-live" initial={calm ? false : { width: 0 }} animate={{ width: `${playable ? (totals.live / playable) * 100 : 0}%` }} transition={{ delay: 0.9, duration: 0.8, ease: EASE }} />
          </span>
          <small>{plural(brackets.length, 'bracket')} · {playable ? Math.round((totals.done / playable) * 100) : 0}% done</small>
        </motion.button>
        {stats.map((stat, i) => <motion.button key={stat.id} type="button" className={`ovp-stat is-${stat.tone}`} onClick={stat.run}
          initial={calm ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.18 + i * 0.07, duration: 0.6, ease: EASE }}>
          <span className="ovp-stat-label"><stat.icon size={16} aria-hidden="true" /> {stat.label}</span>
          <strong><CountUp value={stat.value} calm={calm} /></strong>
          <small>{stat.note}</small>
        </motion.button>)}
      </div>
    </section>

    {ticker.length > 0 && <div className="ovp-ticker" aria-hidden="true">
      <div className="ovp-ticker-track">
        {[0, 1].map(copy => <span key={copy}>{ticker.map(({ bracket, match }) => <React.Fragment key={match.id}>
          {match.status === 'live' ? <b>Live</b> : <em>{bracketScheduleLabel(match)}</em>}
          {shortGame(bracket.gameName)} · {shortTeam(match.team1?.name)} {match.status === 'live' ? `${match.score.team1Score}–${match.score.team2Score}` : 'vs'} {shortTeam(match.team2?.name)}<i />
        </React.Fragment>)}</span>)}
      </div>
    </div>}

    <section className="ovp-chapter" aria-labelledby="ovp-map-title">
      <ChapterHead id="ovp-map-title" n={++chapter} label="Every published match" lines={[{ text: 'Event', thin: true }, { text: 'map' }]} calm={calm}
        action={<ul className="ovp-legend" aria-label="Match states">
          {(['live', 'done', 'alert', 'scheduled', 'pending'] as const).map(state => <li key={state} className={`ov-key is-${state}`}>{TILE_WORD[state]} <strong>{totals[state]}</strong></li>)}
        </ul>} />
      <div className="ovp-map-grid">
        <motion.div className="ovp-map-card" initial={calm ? false : { opacity: 0, y: 40, rotateX: 12 }} whileInView={{ opacity: 1, y: 0, rotateX: 0 }}
          viewport={{ once: true, amount: 0.25 }} transition={{ duration: 0.9, ease: EASE }}>
          <MatchMap lanes={lanes} spotlight={focusLane} onSelect={setMatchId} />
        </motion.div>
        <ol className="ovp-brackets" aria-label="Published brackets">
          {brackets.length ? brackets.map((bracket, i) => {
            const games = bracket.matches.filter(match => !isBye(match));
            const count = (status: Match['status']) => games.filter(match => match.status === status).length;
            const done = count('completed');
            const on = count('live');
            const art = gameArt(bracket);
            return <motion.li key={bracket.id} className={`ovp-bracket${focusLane === bracket.id ? ' is-focus' : ''}`}
              onMouseEnter={() => setFocusLane(bracket.id)} onMouseLeave={() => setFocusLane(null)}
              onFocus={() => setFocusLane(bracket.id)} onBlur={() => setFocusLane(null)}
              initial={calm ? false : { opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.4 }}
              transition={{ delay: i * 0.08, duration: 0.7, ease: EASE }}>
              {art && <img className="ovp-bracket-art" src={art} alt="" loading="lazy" />}
              <button type="button" className="ovp-bracket-main" onClick={() => onOpenBracketStudio(bracket.id)}>
                <span className="ovp-bracket-game">{bracket.title.split(':')[0]}{on > 0 && <span className="ovp-live-chip"><i />{on} live</span>}</span>
                <strong>{bracket.gameName || bracket.title}</strong>
                <span className="ovp-bracket-nums"><b>{done}</b><span>/{games.length} played</span></span>
                <span className="ovp-meter" aria-hidden="true">
                  <motion.span className="is-done" initial={calm ? false : { width: 0 }} whileInView={{ width: `${games.length ? (done / games.length) * 100 : 0}%` }} viewport={{ once: true }} transition={{ delay: 0.3 + i * 0.1, duration: 1, ease: EASE }} />
                  <motion.span className="is-live" initial={calm ? false : { width: 0 }} whileInView={{ width: `${games.length ? (on / games.length) * 100 : 0}%` }} viewport={{ once: true }} transition={{ delay: 0.8 + i * 0.1, duration: 0.6, ease: EASE }} />
                </span>
              </button>
              <button type="button" className="ovp-bracket-desk" onClick={() => onOpenLiveStreamManager(bracket.id)}><Radio size={14} aria-hidden="true" /> Broadcast desk</button>
            </motion.li>;
          }) : <li className="adp-empty">Published brackets will appear here.</li>}
        </ol>
      </div>
    </section>

    <div className="ovp-split">
      <section className="ovp-chapter" aria-labelledby="ovp-next-title">
        <ChapterHead id="ovp-next-title" n={++chapter} label="Manila time" lines={[{ text: 'Up', thin: true }, { text: 'next' }]} calm={calm}
          action={<button type="button" className="ovp-more" onClick={() => openSchedule()}>Full schedule <ArrowRight size={16} aria-hidden="true" /></button>} />
        {timeline.length ? <ol className="ovp-timeline">
          {timeline.map(({ bracket, match, at }, i) => {
            const isLate = at < now - LATE_AFTER;
            return <motion.li key={match.id} initial={calm ? false : { opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.5 }}
              transition={{ delay: i * 0.06, duration: 0.6, ease: EASE }}>
              <button type="button" className={`ovp-slot${isLate ? ' is-late' : ''}`} onClick={() => setMatchId(match.id)}>
                <span className="ovp-slot-time"><strong>{at === Infinity ? '--:--' : manila(at, { hour: '2-digit', minute: '2-digit', hour12: false })}</strong><small>{at === Infinity ? 'No time' : dayWord(at, now)}</small></span>
                <span className="ovp-slot-rail" aria-hidden="true"><i /></span>
                <GameImage bracket={bracket} />
                <span className="ovp-slot-text"><strong>{matchup(match)}</strong><small>{shortGame(bracket.gameName)} · {match.roundName}</small></span>
                {at !== Infinity && <span className={`adp-pill ${isLate ? 'is-warning' : 'is-info'}`}>{countdown(at, now)}</span>}
              </button>
            </motion.li>;
          })}
        </ol> : <p className="adp-empty">No match times are published yet.</p>}
      </section>

      <section className="ovp-chapter" aria-labelledby="ovp-log-title">
        <ChapterHead id="ovp-log-title" n={++chapter} label="Staff actions, sign-ups, reports" lines={[{ text: 'Latest', thin: true }, { text: 'activity' }]} calm={calm}
          action={<button type="button" className="ovp-more" onClick={() => onNavigate('logs')}>Full log <ArrowRight size={16} aria-hidden="true" /></button>} />
        <div className="ovp-log">
          {log.length ? <LogList entries={log.slice(0, 6)} now={now} onNavigate={onNavigate} compact />
            : <p className="adp-empty">No activity yet. Staff changes, sign-ups and reports show here.</p>}
        </div>
        <button type="button" className="ovp-people" onClick={() => onNavigate('users')}>
          <span className="ovp-faces" aria-hidden="true">{people.newest.slice(0, 4).map(user => <span key={user.id} className="adp-avatar">{user.avatarInitials}</span>)}</span>
          <span className="ovp-people-text"><strong>{plural(people.total, 'account')}</strong>
            <small>{people.roles.map(item => `${item.count} ${(ROLE_LABEL[item.role] || item.role).toLowerCase()}`).join(' · ')}{people.newest[0] ? ` · newest: ${people.newest[0].name}` : ''}</small></span>
          <ChevronRight size={18} className="adp-log-go" aria-hidden="true" />
        </button>
      </section>
    </div>

    <Modal open={scheduleOpen} title="Published match schedule" className="account-dialog" onClose={() => setScheduleOpen(false)}>
      <div className="organizer-panel">
        <GameArtworkTiles label="Filter published schedule by game" selected={scheduleGame} onSelect={setScheduleGame} />
        <div className="organizer-schedule-controls">
          <button type="button" className="arena-outline" aria-pressed={!scheduleGame} onClick={() => setScheduleGame('')}>All games</button>
          <label className="module-form">Search schedule<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
        </div>
        <label className="organizer-pending-toggle"><input type="checkbox" checked={includePending} onChange={event => setIncludePending(event.target.checked)} /> Include matches with pending times</label>
        {filtered.length ? <div className="organizer-schedule-list">{filtered.map(entry => matchRow(entry))}</div> : <p className="organizer-empty">{gameBrackets.length ? 'No published times match this selection.' : 'No bracket has been published for this selection yet.'}</p>}
        <footer className="dialog-actions">
          <button type="button" className="arena-outline" disabled={!filtered.length} onClick={async () => {
            try { await navigator.clipboard.writeText(scheduleCSV(exportMatches, exportContext)); showToast('Schedule copied.', 'success'); }
            catch { showToast('Clipboard unavailable. Use Export CSV.', 'error'); }
          }}>Copy schedule</button>
          <button type="button" className="arena-outline" disabled={!filtered.length} onClick={() => downloadSchedule(exportMatches, exportContext)}>Export CSV</button>
        </footer>
      </div>
    </Modal>

    <Modal open={Boolean(matchId)} title={selected ? matchup(selected.match) : 'Match unavailable'} onClose={() => setMatchId('')}
      description={selected && `${selected.bracket.gameName} · ${selected.bracket.title} · ${selected.match.roundName}`}>
      {selected && <div className="organizer-panel">
        <p>{matchName(selected.match)} · {selected.match.matchFormat} · {bracketScheduleLabel(selected.match)}</p>
        <p><span className={`status-pill ${({ live: 'is-danger', completed: 'is-success', alert: 'is-warning' } as Record<string, string>)[selected.match.status] || 'is-info'}`}>{selected.match.status.replace('-', ' ')}</span> · {selected.match.score.team1Score}–{selected.match.score.team2Score}</p>
        {selected.match.winnerId && <p>Winner: {[selected.match.team1, selected.match.team2].find(team => team?.id === selected.match.winnerId)?.name || 'Team name unavailable'}</p>}
        {selected.match.status === 'live' && selected.match.team1 && selected.match.team2 && <div className="organizer-actions">
          <button type="button" className="arena-outline" disabled={scoring} onClick={() => void addWin(selected.match.id, 'team1')}>+1 {selected.match.team1.name}</button>
          <button type="button" className="arena-outline" disabled={scoring} onClick={() => void addWin(selected.match.id, 'team2')}>+1 {selected.match.team2.name}</button>
        </div>}
        <div className="organizer-actions">
          <button type="button" className="arena-outline" onClick={() => onOpenLiveStreamManager(selected.bracket.id, selected.match.id)}>Open in Broadcast desk</button>
          <button type="button" className="arena-outline" onClick={() => onOpenBracketStudio(selected.bracket.id)}>Open bracket</button>
        </div>
      </div>}
    </Modal>
    <Modal open={sharing} title="Share a viewer QR" description="Choose where the QR should take spectators." onClose={() => setSharing(false)}>
      <ViewerQr brackets={brackets} live={live.filter(({ match }) => isWatchableLiveMatch(match))} />
    </Modal>
  </div>;
}

/* ------------------------------------------------------------------ Pieces */

/** A number that counts up from zero when it first shows, then rolls to each new value. */
function CountUp({ value, calm }: { value: number; calm: boolean }) {
  const shown = useMotionValue(calm ? value : 0);
  const text = useTransform(shown, latest => String(Math.round(latest)));
  useEffect(() => {
    if (calm) { shown.set(value); return; }
    const run = animate(shown, value, { duration: 1.1, ease: EASE });
    return () => run.stop();
  }, [value, calm, shown]);
  return <motion.span className="ovp-num">{text}</motion.span>;
}

type Line = { text: string; thin?: boolean };
const RISE = { hidden: { y: '108%', rotate: 5 }, shown: { y: '0%', rotate: 0 } };

/** Chapter heading in the Home poster style: a numbered label, then heavy display words that rise out of a mask. */
function ChapterHead({ id, n, label, lines, calm, action }: { id: string; n: number; label: string; lines: Line[]; calm: boolean; action?: React.ReactNode }) {
  return <header className="ovp-chapter-head">
    <div>
      <p className="ovp-label"><span>{String(n).padStart(2, '0')}</span>{label}</p>
      <h2 id={id} className="ovp-h2">{lines.map((line, i) => <React.Fragment key={line.text}>{i > 0 && ' '}
        <motion.span className="ovp-mask" initial={calm ? false : 'hidden'} whileInView="shown" viewport={{ once: true, amount: 0.6 }}>
          <motion.span className={`ovp-line${line.thin ? ' is-thin' : ''}`} variants={RISE} transition={{ type: 'spring', stiffness: 90, damping: 18, delay: 0.05 + i * 0.09 }}>{line.text}</motion.span>
        </motion.span>
      </React.Fragment>)}</h2>
    </div>
    {action}
  </header>;
}

/**
 * The live match as a poster: game art, LIVE and broadcast state on the frame, the teams in display type and
 * a scorebug with one-tap game wins. Several live matches take turns every 8 seconds (paused while pointed at).
 * With nothing live it shows the next match and how long until it starts.
 */
function OnAir({ live, next, now, calm, scoring, onWin, onOpen, onDesk, onBrackets }: {
  live: Entry[]; next?: Entry & { at: number }; now: number; calm: boolean; scoring: boolean;
  onWin: (matchId: string, side: 'team1' | 'team2') => void; onOpen: (matchId: string) => void;
  onDesk: (bracketId: string, matchId?: string) => void; onBrackets: () => void;
}) {
  const [index, setIndex] = useState(0);
  const hold = useRef(false);
  const rx = useSpring(0, { stiffness: 150, damping: 18 });
  const ry = useSpring(0, { stiffness: 150, damping: 18 });
  const glareX = useTransform(ry, [-10, 10], ['0%', '100%']);
  const glare = useMotionTemplate`radial-gradient(circle at ${glareX} 20%, rgb(255 255 255 / .16), transparent 55%)`;
  useEffect(() => {
    if (live.length < 2 || calm) return;
    const id = window.setInterval(() => { if (!hold.current) setIndex(i => (i + 1) % live.length); }, 8000);
    return () => window.clearInterval(id);
  }, [live.length, calm]);
  const entry = live.length ? live[index % live.length] : next;
  const isLive = Boolean(live.length);
  const art = entry && gameArt(entry.bracket);
  const match = entry?.match;
  const onAir = match ? isWatchableLiveMatch(match) : false;

  return <motion.article className={`ovp-onair${isLive ? ' is-live' : ''}`} style={{ rotateX: rx, rotateY: ry }}
    aria-label={isLive ? 'Live match' : 'Next match'}
    initial={calm ? false : { opacity: 0, rotateY: -24, x: -40 }} animate={{ opacity: 1, rotateY: 0, x: 0 }} transition={{ type: 'spring', stiffness: 60, damping: 16, delay: 0.05 }}
    onPointerMove={event => {
      hold.current = true;
      if (calm || event.pointerType !== 'mouse') return;
      const box = event.currentTarget.getBoundingClientRect();
      ry.set(((event.clientX - box.left) / box.width - 0.5) * 10);
      rx.set(-((event.clientY - box.top) / box.height - 0.5) * 8);
    }}
    onPointerLeave={() => { hold.current = false; rx.set(0); ry.set(0); }}>
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.img key={art || 'none'} className="ovp-onair-art" src={art || '/media/landing/cheer.webp'} alt=""
        initial={calm ? false : { opacity: 0, scale: 1.18 }} animate={{ opacity: 1, scale: 1.06 }} exit={{ opacity: 0 }} transition={{ duration: 0.9, ease: EASE }} />
    </AnimatePresence>
    <span className="ovp-onair-shade" aria-hidden="true" />
    <motion.span className="ovp-onair-glare" style={{ background: glare }} aria-hidden="true" />

    <div className="ovp-onair-top">
      {isLive ? <span className="ovp-badge-live"><i />Live</span> : <span className="ovp-badge"><Clock size={14} aria-hidden="true" />{next ? `Next · ${countdown(next.at, now)}` : 'Nothing scheduled'}</span>}
      {entry && <span className="ovp-badge">{shortGame(entry.bracket.gameName)} · {entry.match.roundName}</span>}
      {isLive && <span className={`ovp-badge ${onAir ? 'is-ok' : 'is-off'}`}>{onAir ? 'On air' : 'No broadcast'}</span>}
      {live.length > 1 && <span className="ovp-pager" role="group" aria-label="Live matches">
        {live.map((item, i) => <button key={item.match.id} type="button" aria-label={`Show ${matchup(item.match)}`} aria-pressed={i === index % live.length} onClick={() => setIndex(i)} />)}
      </span>}
    </div>

    {match ? <AnimatePresence mode="wait" initial={false}>
      <motion.div key={match.id} className="ovp-onair-body" initial={calm ? false : { opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} transition={{ duration: 0.5, ease: EASE }}>
        <h2 className="ovp-onair-title">
          <span className="ovp-mask"><motion.span className="ovp-line" initial={calm ? false : { y: '105%' }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 90, damping: 18, delay: 0.1 }}>{shortTeam(match.team1?.name)}</motion.span></span>
          <span className="ovp-mask is-vs"><motion.span className="ovp-line is-thin" initial={calm ? false : { y: '105%' }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 90, damping: 18, delay: 0.18 }}>vs</motion.span></span>
          <span className="ovp-mask"><motion.span className="ovp-line is-brand" initial={calm ? false : { y: '105%' }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 90, damping: 18, delay: 0.26 }}>{shortTeam(match.team2?.name)}</motion.span></span>
        </h2>
        <p className="ovp-onair-sub">{entry!.bracket.title} · {match.matchFormat || matchName(match)}{!isLive && next && next.at !== Infinity ? ` · ${bracketScheduleLabel(match)}` : ''}</p>

        <div className="ovp-onair-actions">
          {isLive && match.team1 && match.team2 ? <div className="ovp-scorebug" aria-label={`Score ${match.score.team1Score} to ${match.score.team2Score}`}>
            <button type="button" disabled={scoring} onClick={() => onWin(match.id, 'team1')} aria-label={`Add a game win for ${match.team1.name}`}><Plus size={14} aria-hidden="true" /></button>
            <AnimatePresence mode="popLayout" initial={false}><motion.b key={`a${match.score.team1Score}`} initial={{ y: -24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }}>{match.score.team1Score}</motion.b></AnimatePresence>
            <i>–</i>
            <AnimatePresence mode="popLayout" initial={false}><motion.b key={`b${match.score.team2Score}`} initial={{ y: -24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }}>{match.score.team2Score}</motion.b></AnimatePresence>
            <button type="button" disabled={scoring} onClick={() => onWin(match.id, 'team2')} aria-label={`Add a game win for ${match.team2.name}`}><Plus size={14} aria-hidden="true" /></button>
          </div> : null}
          <button type="button" className="arena-primary" onClick={() => onDesk(entry!.bracket.id, match.id)}><Radio size={16} aria-hidden="true" />{isLive ? (onAir ? 'Broadcast desk' : 'Connect broadcast') : 'Prepare broadcast'}</button>
          <button type="button" className="arena-outline ovp-glass" onClick={() => onOpen(match.id)}>Details</button>
        </div>
      </motion.div>
    </AnimatePresence> : <div className="ovp-onair-body">
      <h2 className="ovp-onair-title"><span className="ovp-line is-thin">Quiet</span> <span className="ovp-line">arena.</span></h2>
      <p className="ovp-onair-sub">No match is live or scheduled. Publish a bracket and set match times to fill this.</p>
      <div className="ovp-onair-actions"><button type="button" className="arena-primary" onClick={onBrackets}><GitBranch size={16} aria-hidden="true" />Brackets</button></div>
    </div>}
  </motion.article>;
}

function GameImage({ bracket }: { bracket: BracketDraft }) {
  const artwork = gameArt(bracket);
  return artwork ? <img className="organizer-game-art" src={artwork} alt="" /> : <span className="match-center-row-icon"><GitBranch size={16} /></span>;
}

function ViewerQr({ brackets, live }: { brackets: BracketDraft[]; live: Entry[] }) {
  const { showToast } = useToast();
  const [site, setSite] = useState(window.location.origin);
  const [destination, setDestination] = useState('#/arena/current-live');
  const [image, setImage] = useState('');
  const [failed, setFailed] = useState(false);
  const destinations = [
    { value: '#/arena/current-live', label: 'Match center · all games' },
    ...brackets.map(bracket => ({ value: `#/arena/brackets?${new URLSearchParams({ bracket: bracket.id })}`, label: `${bracket.gameName} · ${bracket.title}` })),
    ...live.map(({ bracket, match }) => ({ value: `#/arena/live?${new URLSearchParams({ match: match.id })}`, label: `Live · ${bracket.gameName} · ${matchup(match)}` })),
  ];
  const selected = destinations.find(item => item.value === destination) ?? destinations[0];
  let link = '';
  try {
    const url = new URL(site.trim());
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
      url.hash = selected.value;
      link = url.href;
    }
  } catch {}
  useEffect(() => {
    let active = true;
    setImage('');
    setFailed(false);
    if (link) void import('qrcode').then(({ toDataURL }) => toDataURL(link, { width: 224, margin: 4 }))
      .then(value => { if (active) setImage(value); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [link]);

  return <div className="module-form">
    <label>Viewer destination<select value={selected.value} onChange={event => setDestination(event.target.value)}>
      {destinations.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select></label>
    <label>ArenaHub site address<input type="url" value={site} onChange={event => setSite(event.target.value)} /></label>
    <p className="studio-muted">Use an ArenaHub address viewers can reach. A localhost link only opens on this computer. Normal sign-in and spectator access apply.</p>
    {image && <img className="organizer-qr" width="224" height="224" src={image} alt="Scan to open the selected ArenaHub viewer page" />}
    {failed && <p className="module-error">The QR could not be generated. You can still copy the link.</p>}
    <div className="organizer-actions">
      <button type="button" disabled={!link} className="arena-outline" onClick={async () => {
        try { await navigator.clipboard.writeText(link); showToast('Viewer link copied.', 'success'); }
        catch { showToast('Could not copy the viewer link.', 'error'); }
      }}>Copy viewer link</button>
      {image && <a className="arena-outline" href={image} download="arenahub-viewer-qr.png">Download QR</a>}
    </div>
  </div>;
}
