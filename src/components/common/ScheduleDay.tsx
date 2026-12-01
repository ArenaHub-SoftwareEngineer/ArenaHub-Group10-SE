import React, { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { BracketDraft, Match, Team } from '../../lib/types';
import { INSTITUTION_COLLEGES } from '../../lib/colleges';
import { publicationGameKey } from '../../lib/bracketPublication';
import { FAIR_PLAY_GAMES } from '../../lib/fairPlayGames';
import { matchName } from '../../lib/matchName';
import { scheduleTimeLabel } from '../../lib/matchTiming';
import { scheduleMatchTitle } from './MatchCalendar';
import { TeamCrest } from '../three/TeamCrest';
import { ChevronLeft, ChevronRight, Edit2, Radio, Trash2, Users } from '../ui/Icons';

const STATUS_LABEL: Record<Match['status'], string> = {
  live: 'Live', upcoming: 'Upcoming', completed: 'Final', alert: 'On hold', 'pre-match': 'Pre-match',
};
const TBD_COLOR = '#5b5b66';
const weekday = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' });
const monthDay = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

interface Side { name: string; monogram: string; color: string; logo?: string; known: boolean }

/** A team's crest: the logo the organizer uploaded, else the college code on its college colour. */
function sideOf(team: Team | undefined, bracket: BracketDraft | undefined): Side {
  if (!team || team.isBye) return { name: 'To be determined', monogram: '?', color: TBD_COLOR, known: false };
  const code = (team.collegeCode || '').trim().toUpperCase();
  const college = INSTITUTION_COLLEGES.find(c => c.code.toUpperCase() === code);
  return {
    name: team.name, known: true,
    monogram: code || team.name.split(/\s+/).map(word => word[0]).join('').slice(0, 3).toUpperCase(),
    color: college?.color || '#ff6600', logo: bracket?.appearance?.teams?.[team.id]?.image,
  };
}

function Crest({ side, size = 'sm' }: { side: Side; size?: 'sm' | 'md' }) {
  return <span className={`sched-crest is-${size}${side.known ? '' : ' is-tbd'}`} style={{ '--crest': side.color } as CSSProperties} aria-hidden="true">
    {side.logo ? <img src={side.logo} alt="" loading="lazy" /> : <b>{side.monogram}</b>}
  </span>;
}

export interface ScheduleDayActions {
  canEdit: (match: Match) => boolean;
  onEdit: (match: Match) => void;
  onRemove: (match: Match) => void;
  busy?: boolean;
}

/**
 * One day of the schedule: a strip to step between match days, a face-off with both teams' 3D crests for the
 * chosen match, and a card per match. Read-only unless `actions` is given (the admin schedule only).
 */
export function ScheduleDayView({ date, dates, onDateChange, matches, brackets, today, onWatch, actions }: {
  date: string;
  /** Every date that has matches, sorted. */
  dates: string[];
  onDateChange: (date: string) => void;
  matches: Match[];
  brackets: BracketDraft[];
  today: string;
  onWatch?: (match: Match) => void;
  actions?: ScheduleDayActions;
}) {
  const bracketOf = useMemo(() => {
    const map = new Map<string, BracketDraft>();
    for (const bracket of brackets) for (const match of bracket.matches) map.set(match.id, bracket);
    return map;
  }, [brackets]);
  const pick = () => (matches.find(m => m.status === 'live') ?? matches.find(m => m.status !== 'completed') ?? matches[0])?.id ?? '';
  const [chosenId, setChosenId] = useState(pick);
  const [spin, setSpin] = useState(0);
  useEffect(() => { setChosenId(pick()); setSpin(value => value + 1); }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = matches.find(m => m.id === chosenId) ?? matches[0];
  const choose = (match: Match) => { if (match.id === chosen?.id) return; setChosenId(match.id); setSpin(value => value + 1); };

  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('[aria-current="date"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [date]);
  const index = dates.indexOf(date);
  const showTitles = brackets.length > 1;

  return <div className="sched-day">
    {dates.length > 1 && <nav className="sched-strip" aria-label="Match days">
      <button type="button" className="quiet-icon-button" aria-label="Previous match day" disabled={index <= 0} onClick={() => onDateChange(dates[index - 1])}><ChevronLeft size={18} /></button>
      <div className="sched-strip-days" ref={strip}>
        {dates.map(day => <button key={day} type="button" className={`sched-strip-day${day === today ? ' is-today' : ''}`}
          aria-current={day === date ? 'date' : undefined} onClick={() => onDateChange(day)}>
          <small>{weekday.format(utc(day))}</small><strong>{monthDay.format(utc(day))}</strong>
        </button>)}
      </div>
      <button type="button" className="quiet-icon-button" aria-label="Next match day" disabled={index === -1 || index >= dates.length - 1} onClick={() => onDateChange(dates[index + 1])}><ChevronRight size={18} /></button>
    </nav>}

    {!matches.length ? <p className="schedule-empty schedule-empty-panel">No matches on this date.</p> : <>
      {chosen && <FaceOff match={chosen} bracket={bracketOf.get(chosen.id)} spin={spin} past={date < today} onWatch={onWatch} />}

      <section aria-label={`Scheduled matches, ${matches.length}`}>
        <h3 className="sched-list-title">Matches <span>{matches.length}</span></h3>
        <ol className="sched-list">
          {matches.map(match => {
            const bracket = bracketOf.get(match.id);
            const a = sideOf(match.team1, bracket), b = sideOf(match.team2, bracket);
            const done = match.status === 'completed', live = match.status === 'live';
            const s1 = match.score?.team1Score ?? 0, s2 = match.score?.team2Score ?? 0;
            const art = FAIR_PLAY_GAMES.find(game => bracket && `game-${game.id}` === publicationGameKey(bracket))?.image;
            const editable = actions?.canEdit(match);
            return <li key={match.id} className={`sched-card${match.id === chosen?.id ? ' is-chosen' : ''}`} data-status={match.status}>
              <button type="button" className="sched-card-main" aria-pressed={match.id === chosen?.id} onClick={() => choose(match)}>
                <span className="sched-card-time"><time>{scheduleTimeLabel(match)}</time>
                  <span className="schedule-status" data-status={match.status}>{live && <i aria-hidden="true" />}{match.status === 'upcoming' && date < today ? 'Scheduled' : STATUS_LABEL[match.status]}</span>
                </span>
                {match.lobby ? <span className="sched-card-lobby">
                  {art ? <img src={art} alt="" /> : <Users size={18} />}
                  <strong>{scheduleMatchTitle(match)}</strong>
                </span> : <span className="sched-card-teams">
                  <span className={`sched-team${done && s1 > s2 ? ' is-winner' : ''}`}><Crest side={a} /><strong>{a.name}</strong>{(done || live) && <b>{s1}</b>}</span>
                  <span className={`sched-team${done && s2 > s1 ? ' is-winner' : ''}`}><Crest side={b} /><strong>{b.name}</strong>{(done || live) && <b>{s2}</b>}</span>
                </span>}
                <small className="sched-card-meta">{[showTitles && bracket?.title, matchName(match), match.lobby ? undefined : match.roundName, match.matchFormat].filter(Boolean).join(' · ')}</small>
              </button>
              {(editable || (live && onWatch)) && <div className="sched-card-actions">
                {live && onWatch && <button type="button" className="arena-primary arena-sm" onClick={() => onWatch(match)}><Radio size={14} /> Watch</button>}
                {editable && <>
                  <button type="button" disabled={actions!.busy} className="arena-outline arena-sm" aria-label={`Edit schedule for ${matchName(match)}`} onClick={() => actions!.onEdit(match)}><Edit2 size={14} aria-hidden="true" /> Edit</button>
                  <button type="button" disabled={actions!.busy} className="arena-outline arena-sm arena-danger-text" aria-label={`Remove schedule for ${matchName(match)}`} onClick={() => actions!.onRemove(match)}><Trash2 size={14} aria-hidden="true" /> Remove</button>
                </>}
              </div>}
            </li>;
          })}
        </ol>
      </section>
    </>}
  </div>;
}

/** The chosen match, big: two 3D crests facing each other with the time or the score between them. */
function FaceOff({ match, bracket, spin, past, onWatch }: { match: Match; bracket?: BracketDraft; spin: number; past: boolean; onWatch?: (match: Match) => void }) {
  const art = FAIR_PLAY_GAMES.find(game => bracket && `game-${game.id}` === publicationGameKey(bracket))?.image;
  const a = sideOf(match.team1, bracket), b = sideOf(match.team2, bracket);
  const scored = match.status === 'live' || match.status === 'completed';
  const style = { '--a': a.color, '--b': b.color } as CSSProperties;
  return <section className="sched-faceoff" style={style} aria-live="polite" aria-label={`${matchName(match)}: ${scheduleMatchTitle(match)}`}>
    {art && <img className="sched-faceoff-art" src={art} alt="" />}
    <p className="sched-faceoff-kicker">{[bracket?.gameName, matchName(match), match.lobby ? undefined : match.roundName, match.matchFormat].filter(Boolean).join(' · ')}</p>
    {match.lobby ? <div className="sched-faceoff-lobby"><Users size={28} aria-hidden="true" /><strong>{scheduleMatchTitle(match)}</strong></div>
      : <div className="sched-faceoff-row">
        <div className="sched-faceoff-side"><div className="sched-faceoff-crest"><TeamCrest logo={a.logo} monogram={a.monogram} color={a.color} spinKey={spin} /></div><strong>{a.name}</strong></div>
        <div className="sched-faceoff-mid">
          {scored ? <span className="sched-faceoff-score">{match.score?.team1Score ?? 0}<i>–</i>{match.score?.team2Score ?? 0}</span> : <span className="sched-faceoff-vs">VS</span>}
          <time>{scheduleTimeLabel(match)}</time>
          <span className="schedule-status" data-status={match.status}>{match.status === 'live' && <i aria-hidden="true" />}{match.status === 'upcoming' && past ? 'Scheduled' : STATUS_LABEL[match.status]}</span>
          {match.status === 'live' && onWatch && <button type="button" className="arena-primary arena-sm" onClick={() => onWatch(match)}><Radio size={14} /> Watch live</button>}
        </div>
        <div className="sched-faceoff-side"><div className="sched-faceoff-crest"><TeamCrest logo={b.logo} monogram={b.monogram} color={b.color} spinKey={spin} /></div><strong>{b.name}</strong></div>
      </div>}
  </section>;
}
