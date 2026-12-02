// Live views of the system inside an Arena AI answer: the real bracket, the schedule and the standings.
// The answer only names what to show (ids and filters); everything here is drawn from the published records
// the browser already holds, so it updates live and is still current when an old chat is reopened.
import React, { useEffect, useMemo, useState } from 'react';
import { firestoreService } from '../../lib/firestore';
import { publicationGameKey } from '../../lib/bracketPublication';
import { scheduleMatches, computeStandings } from '../../lib/formats/placement';
import { getTournamentStandings } from '../../lib/standings';
import { manilaToday, scheduleDate, timeOrder } from '../../lib/calendar';
import { matchName } from '../../lib/matchName';
import type { BracketDraft, Match } from '../../lib/types';
import type { BracketEmbed, ScheduleEmbed, StandingsEmbed } from '../../lib/aiBlocks';
import { TournamentBracketCanvas } from './TournamentBracketCanvas';
import { PlacementStandingsView } from './PlacementStandingsView';
import { CollegeLogo } from '../common/CollegeLogo';
import { ArrowUpRight, Calendar, GitBranch, Trophy } from '../ui/Icons';

/** Where a click in a live view leads. Matches open their page; the rest open the matching full page. */
export interface EmbedNavigation {
  onOpenReference?: (ref: { bracketId?: string; matchId?: string }) => void;
  onOpenSchedule?: (bracketId?: string) => void;
}

const GAME_SHORT: Record<string, string> = { 'game-mlbb': 'MLBB', 'game-dota2': 'Dota 2', 'game-codm-mp': 'CODM MP', 'game-codm-br': 'CODM BR' };
const shortGame = (b: BracketDraft) => GAME_SHORT[publicationGameKey(b)] || b.gameName;
const inGame = (b: BracketDraft, game?: string) => !game || publicationGameKey(b) === `game-${game}`;
const playable = (m: Match) => !m.inactive && !m.team1?.isBye && !m.team2?.isBye;

/** Every published event (Battle Royale included), kept in step with the live records. */
function useEvents() {
  const [events, setEvents] = useState<BracketDraft[]>(() => firestoreService.getPublishedEvents());
  useEffect(() => firestoreService.subscribe(() => setEvents(firestoreService.getPublishedEvents())), []);
  return events;
}

function EmbedShell({ icon, title, meta, action, children, wide }: { icon: React.ReactNode; title: string; meta?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return <figure className={`answer-embed${wide ? ' is-wide' : ''}`}>
    <figcaption className="answer-embed-head">
      <span className="answer-embed-icon" aria-hidden="true">{icon}</span>
      <span className="answer-embed-title"><strong>{title}</strong>{meta && <small>{meta}</small>}</span>
      {action}
    </figcaption>
    {children}
  </figure>;
}

const OpenLink = ({ label, onClick }: { label: string; onClick?: () => void }) => onClick
  ? <button type="button" className="answer-embed-open" onClick={onClick}>{label}<ArrowUpRight size={14} aria-hidden="true" /></button> : null;

function EmptyView({ text }: { text: string }) { return <p className="answer-embed-empty">{text}</p>; }

/** Game tabs when the answer could not tell which tournament was meant. */
function EventTabs({ events, active, onPick }: { events: BracketDraft[]; active?: string; onPick: (id: string) => void }) {
  if (events.length < 2) return null;
  return <div className="answer-embed-tabs" role="tablist" aria-label="Tournament">
    {events.map(b => <button key={b.id} type="button" role="tab" aria-selected={b.id === active} onClick={() => onPick(b.id)}>{shortGame(b)}</button>)}
  </div>;
}

export function BracketView({ block, nav }: { block: BracketEmbed; nav: EmbedNavigation }) {
  const events = useEvents();
  const choices = useMemo(() => events.filter(b => inGame(b, block.game)), [events, block.game]);
  const [picked, setPicked] = useState<string | undefined>(block.bracketId);
  const bracket = events.find(b => b.id === picked) || (block.bracketId ? undefined : choices[0]);
  const rounds = useMemo(() => {
    if (!bracket || bracket.placement) return [];
    const max = Math.max(1, ...bracket.matches.map(m => m.round));
    return Array.from({ length: max }, (_, i) => bracket.matches.filter(m => m.round === i + 1));
  }, [bracket]);
  if (!bracket) return <EmbedShell icon={<GitBranch size={16} />} title={block.title || 'Bracket'}><EmptyView text="This bracket is not published anymore." /></EmbedShell>;
  const all = scheduleMatches(bracket).filter(playable);
  const live = all.filter(m => m.status === 'live').length, done = all.filter(m => m.status === 'completed').length;
  return <EmbedShell wide icon={<GitBranch size={16} />} title={bracket.title}
    meta={<>{shortGame(bracket)} · {bracket.format}{live ? <> · <b className="answer-embed-live">{live} live</b></> : null} · {done} of {all.length} played</>}
    action={<OpenLink label="Open bracket" onClick={nav.onOpenReference && (() => nav.onOpenReference!({ bracketId: bracket.id }))} />}>
    {!block.bracketId && <EventTabs events={choices.length ? choices : events} active={bracket.id} onPick={setPicked} />}
    {bracket.placement ? <div className="answer-embed-scroll"><PlacementStandingsView event={bracket.placement} /></div>
      : <div className="viewer-bracket-board answer-embed-board"><TournamentBracketCanvas key={bracket.id} rounds={rounds} appearance={bracket.appearance}
        onSelectMatch={m => nav.onOpenReference?.({ bracketId: bracket.id, matchId: m.id })} /></div>}
  </EmbedShell>;
}

interface Row { bracket: BracketDraft; match: Match; day: string | null }

export function ScheduleView({ block, nav }: { block: ScheduleEmbed; nav: EmbedNavigation }) {
  const events = useEvents();
  const today = manilaToday();
  const rows = useMemo<Row[]>(() => events
    .filter(b => inGame(b, block.game) && (!block.bracketId || b.id === block.bracketId))
    .flatMap(bracket => scheduleMatches(bracket).filter(playable).map(match => ({ bracket, match, day: scheduleDate(match.scheduledDate || '', today) })))
    .sort((a, b) => (a.day || '9999').localeCompare(b.day || '9999') || timeOrder(a.match.scheduledTime || '') - timeOrder(b.match.scheduledTime || '')),
  [events, block.game, block.bracketId, today]);
  const days = useMemo(() => [...new Set(rows.map(r => r.day).filter((d): d is string => !!d))], [rows]);
  // Open on the day asked about, else today, else the next day with a match still to play.
  const start = (block.date && days.includes(block.date) ? block.date : undefined)
    || (days.includes(today) ? today : undefined)
    || rows.find(r => r.day && r.day >= today && r.match.status !== 'completed')?.day
    || days.at(-1);
  const [day, setDay] = useState<string | undefined>(undefined);
  const shown = day ?? start;
  const [all, setAll] = useState(false);
  const list = rows.filter(r => r.day === shown);
  const visible = all ? list : list.slice(0, 8);
  const label = (d: string) => d === today ? 'Today' : new Date(`${d}T00:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });
  const scope = block.bracketId ? events.find(b => b.id === block.bracketId) : undefined;
  return <EmbedShell icon={<Calendar size={16} />} title={scope ? `${scope.title} schedule` : block.game ? `${GAME_SHORT[`game-${block.game}`]} schedule` : 'Schedule'}
    meta="Manila time · tap a match to open it"
    action={<OpenLink label="Full schedule" onClick={nav.onOpenSchedule && (() => nav.onOpenSchedule!(block.bracketId || events.find(b => inGame(b, block.game))?.id))} />}>
    {block.date && !days.includes(block.date) && <p className="answer-embed-note">Nothing is scheduled on {label(block.date)}. Showing the closest day with matches.</p>}
    {days.length > 1 && <div className="answer-embed-days" role="tablist" aria-label="Day">
      {days.map(d => <button key={d} type="button" role="tab" aria-selected={d === shown} className={d < today ? 'is-past' : undefined} onClick={() => { setDay(d); setAll(false); }}>
        {label(d)}<small>{rows.filter(r => r.day === d).length}</small>
      </button>)}
    </div>}
    {!list.length ? <EmptyView text={rows.length ? 'No matches with a set date yet.' : 'No matches are scheduled yet.'} /> : <ul className="answer-schedule">
      {visible.map(({ bracket, match }) => {
        const live = match.status === 'live', done = match.status === 'completed';
        const scored = done || live ? [match.score?.team1Score, match.score?.team2Score].every(Number.isFinite) : false;
        const winner1 = done && match.winnerId === match.team1?.id, winner2 = done && match.winnerId === match.team2?.id;
        return <li key={match.id}>
          <button type="button" className={`answer-schedule-row${live ? ' is-live' : ''}${done ? ' is-done' : ''}`} disabled={!nav.onOpenReference}
            onClick={() => nav.onOpenReference?.({ bracketId: bracket.id, matchId: match.id })}
            aria-label={`${match.team1?.name || 'To be decided'} vs ${match.team2?.name || 'To be decided'}, ${match.scheduledTime || 'time pending'}`}>
            <span className="answer-schedule-time">{match.scheduledTime?.trim() || '—'}<small>{shortGame(bracket)}</small></span>
            {match.lobby ? <span className="answer-schedule-teams"><span>{match.roundName}</span><small>{match.lobby.squads} squads</small></span>
              : <span className="answer-schedule-teams">
                <span className={winner1 ? 'is-winner' : undefined}><CollegeLogo code={match.team1?.collegeCode} size="sm" />{match.team1?.name || 'To be decided'}</span>
                <b>{scored ? `${match.score.team1Score}-${match.score.team2Score}` : 'vs'}</b>
                <span className={winner2 ? 'is-winner' : undefined}><CollegeLogo code={match.team2?.collegeCode} size="sm" />{match.team2?.name || 'To be decided'}</span>
              </span>}
            <span className="answer-schedule-state">
              <span className={`status-pill ${live ? 'is-danger' : done ? 'is-success' : 'is-info'}`}>{live ? 'Live' : done ? 'Final' : matchName(match) || 'Upcoming'}</span>
            </span>
          </button>
        </li>;
      })}
    </ul>}
    {list.length > 8 && <button type="button" className="answer-embed-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length} matches`}</button>}
  </EmbedShell>;
}

export function StandingsView({ block, nav }: { block: StandingsEmbed; nav: EmbedNavigation }) {
  const events = useEvents();
  const choices = events.filter(b => inGame(b, block.game));
  const [picked, setPicked] = useState<string | undefined>(block.bracketId);
  const bracket = events.find(b => b.id === picked) || (block.bracketId ? undefined : choices[0]);
  const tabs = !block.bracketId && <EventTabs events={choices.length ? choices : events} active={bracket?.id} onPick={setPicked} />;
  if (!bracket) return <EmbedShell icon={<Trophy size={16} />} title={block.title || 'Standings'}><EmptyView text="This tournament is not published anymore." /></EmbedShell>;
  const action = <OpenLink label="Open bracket" onClick={nav.onOpenReference && (() => nav.onOpenReference!({ bracketId: bracket.id }))} />;
  if (bracket.placement) return <EmbedShell wide icon={<Trophy size={16} />} title={`${bracket.title} standings`} meta={shortGame(bracket)} action={action}>
    {tabs}
    {computeStandings(bracket.placement).length ? <div className="answer-embed-scroll"><PlacementStandingsView event={bracket.placement} /></div> : <EmptyView text="No games are finished yet." />}
  </EmbedShell>;
  const rows = getTournamentStandings(bracket.matches);
  const peak = Math.max(1, ...rows.map(r => r.wins));
  return <EmbedShell icon={<Trophy size={16} />} title={`${bracket.title} standings`} meta={`${shortGame(bracket)} · finished series only`} action={action}>
    {tabs}
    {!rows.length ? <EmptyView text="No series is finished yet, so there are no standings." /> : <div className="answer-table-wrap" tabIndex={0} role="region" aria-label="Standings, scrolls sideways on small screens">
      <table className="answer-table answer-standings">
        <thead><tr><th scope="col" className="is-number">Rank</th><th scope="col">Team</th><th scope="col" className="is-number">W</th><th scope="col" className="is-number">L</th><th scope="col" className="is-number">Games</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.team.id}>
          <td className="is-number">{i + 1}</td>
          <td><span className="answer-standings-team"><CollegeLogo code={r.team.collegeCode} size="sm" />{r.team.name}</span></td>
          <td className="is-number"><span className="answer-bar-cell"><span className="answer-bar" aria-hidden="true"><span style={{ width: `${Math.max(4, (r.wins / peak) * 100)}%` }} /></span>{r.wins}</span></td>
          <td className="is-number">{r.losses}</td>
          <td className="is-number">{r.gameWins}-{r.gameLosses}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </EmbedShell>;
}
