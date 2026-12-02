import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Match } from '../../lib/types';
import { bracketScheduleLabel, manilaToday, scheduleDate, timeOrder } from '../../lib/calendar';
import { scheduleTimeLabel } from '../../lib/matchTiming';
import { startsAt } from '../../lib/adminInsights';
import { useNow } from '../admin/SystemLog';
import { CollegeLogo } from './CollegeLogo';
import './matchPoster.css';

/* Pieces of the match "poster" pop-ups (Match center, admin Overview, schedules): a crest face-off and a ticking countdown. */

export const GAME_SHORT: Record<string, string> = { mlbb: 'MLBB', dota2: 'Dota 2', 'codm-mp': 'CODM MP', 'codm-br': 'CODM BR', codm: 'CODM' };

/** "Today · 2:00 PM", "Tomorrow · 7:30 PM" or "Dec 7 · 8:00 AM"; the plain schedule label when the date or time is unclear. */
export function whenLabel(match: Match) {
  const day = scheduleDate(match.scheduledDate?.trim() || '');
  if (!day || timeOrder(match.scheduledTime || '') === 9999) return bracketScheduleLabel(match);
  const today = manilaToday();
  const tomorrow = manilaToday(new Date(Date.now() + 86_400_000));
  const date = day === today ? 'Today' : day === tomorrow ? 'Tomorrow'
    : new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });
  return `${date} · ${scheduleTimeLabel(match)}`;
}

export const teamCode = (team?: { collegeCode?: string; name?: string }) => team?.collegeCode || (team?.name || 'TBD').split(/\s+/)[0].slice(0, 6).toUpperCase();

/** Two crests, short codes and the score (or a big "vs"): the match at a glance, no sentence needed. */
export function Faceoff({ match, calm, score = false, names = false }: { match: Match; calm: boolean; score?: boolean; names?: boolean }) {
  const side = (team: Match['team1'], i: number) => <motion.span className="mc-side" initial={calm ? false : { opacity: 0, y: 18, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={{ type: 'spring', stiffness: 160, damping: 18, delay: 0.08 + i * 0.1 }}>
    <span className="mc-crest"><CollegeLogo code={teamCode(team)} size="lg" /></span>
    <strong>{teamCode(team)}</strong>
    <small>{team?.name || 'To be decided'}</small>
  </motion.span>;
  return <div className={`mc-faceoff${names ? ' has-names' : ''}`} aria-hidden="true">
    {side(match.team1, 0)}
    <span className="mc-mid">{score ? <><AnimatePresence mode="popLayout" initial={false}><motion.b key={`a${match.score.team1Score}`} initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }}>{match.score.team1Score}</motion.b></AnimatePresence>
      <i>:</i><AnimatePresence mode="popLayout" initial={false}><motion.b key={`b${match.score.team2Score}`} initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }}>{match.score.team2Score}</motion.b></AnimatePresence></>
      : <em>vs</em>}</span>
    {side(match.team2, 1)}
  </div>;
}

/** A ticking countdown to the start; "Starting soon" once the time has passed. */
export function Countdown({ match, waiting, hint = 'It opens here the moment it goes live.' }: { match: Match; waiting: boolean; hint?: string }) {
  const now = useNow(1000);
  const at = startsAt(match);
  if (match.status === 'completed') return <p className="mc-count-line">Final <b>{match.score.team1Score}:{match.score.team2Score}</b></p>;
  if (at === null || at <= now) return <div className="mc-countdown is-soon"><span className="mc-pulse" aria-hidden="true" /><strong>{at === null && !waiting ? 'Time to be announced' : 'Any minute now'}</strong>{hint && <small>{hint}</small>}</div>;
  const left = Math.floor((at - now) / 1000);
  const days = Math.floor(left / 86400);
  const parts = days >= 2 ? [[days, 'days'], [Math.floor((left % 86400) / 3600), 'hrs']] : [[Math.floor(left / 3600), 'hrs'], [Math.floor((left % 3600) / 60), 'min'], [left % 60, 'sec']];
  return <div className="mc-countdown" role="timer" aria-label={`Starts ${whenLabel(match)}`}>
    <div className="mc-digits">{parts.map(([value, unit]) => <span key={unit as string} className="mc-digit">
      <AnimatePresence mode="popLayout" initial={false}><motion.b key={value as number} initial={{ y: -14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 14, opacity: 0 }} transition={{ duration: 0.25 }}>{String(value).padStart(2, '0')}</motion.b></AnimatePresence>
      <small>{unit as string}</small>
    </span>)}</div>
    <small>{whenLabel(match)}</small>
  </div>;
}

const STATUS: Record<Match['status'], [string, string]> = {
  live: ['Live', 'is-live'], upcoming: ['Upcoming', 'is-upcoming'], 'pre-match': ['Teams checking in', 'is-upcoming'],
  completed: ['Final', 'is-done'], alert: ['Needs attention', 'is-warn'],
};

/** The match state as one coloured glass chip; a beating dot while live. */
export function MatchStatusChip({ status }: { status: Match['status'] }) {
  const [label, tone] = STATUS[status] ?? [status, ''];
  return <span className={`mc-glass-chip ${tone}`}>{status === 'live' && <i aria-hidden="true" />}{label}</span>;
}
