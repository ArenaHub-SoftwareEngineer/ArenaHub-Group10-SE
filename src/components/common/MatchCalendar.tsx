import React from 'react';
import { manilaToday, scheduleDate, timeOrder } from '../../lib/calendar';
import type { BracketDraft, Match } from '../../lib/types';
import { ChevronLeft, ChevronRight } from '../ui/Icons';
import { matchName } from '../../lib/matchName';
import { clock24, clockLabel, scheduleTimeLabel } from '../../lib/matchTiming';
import { publicationGameKey } from '../../lib/bracketPublication';
import { FAIR_PLAY_GAMES } from '../../lib/fairPlayGames';
import { Crest, sideOf } from './ScheduleCrest';

const monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dayLabel = new Intl.DateTimeFormat('en', { dateStyle: 'full', timeZone: 'UTC' });
const dayTitle = new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PREVIEW_LIMIT = 2;
const SLOT_COLORS = 8;

export const scheduleDayTitle = (date: string) => dayTitle.format(new Date(`${date}T00:00:00Z`));

export function ScheduleDayAgenda({ count, children }: { count: number; children: React.ReactNode }) {
  return <section className="schedule-day-agenda" aria-label="Scheduled matches">
    <h3>Scheduled matches <span>{count}</span></h3>
    <div className="schedule-day schedule-day-entries" tabIndex={count ? 0 : undefined}>
      {count ? children : <p className="schedule-empty">No matches on this date.</p>}
    </div>
  </section>;
}

export function calendarMonth(date: string): Date {
  return new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
}

export function scheduleMatchTitle(match: Match): string {
  if (match.lobby) return `${match.roundName} · ${match.lobby.squads} squads`;
  if (!match.team1 && !match.team2) return 'Teams to be determined';
  return `${match.team1?.name || 'To be determined'} vs ${match.team2?.name || 'To be determined'}`;
}

export function scheduledMatchesByDay(matches: Match[], today = manilaToday()) {
  const events = new Map<string, Match[]>();
  for (const match of [...matches].sort((a, b) => timeOrder(a.scheduledTime || '') - timeOrder(b.scheduledTime || ''))) {
    const date = scheduleDate(match.scheduledDate || '', today);
    if (!date || timeOrder(match.scheduledTime || '') === 9999) continue;
    const entries = events.get(date) ?? [];
    entries.push(match);
    events.set(date, entries);
  }
  return events;
}

/**
 * A month of matches. Each entry is the two teams' crests and the start time, so a busy month reads as teams,
 * not as "Match 9". With brackets from more than one game, each entry also carries its game's picture.
 */
export function MatchCalendar({ month, events, selectedDay, onMonthChange, onSelectDay, variant = 'draft', brackets = [] }: {
  month: Date;
  events: Map<string, Match[]>;
  selectedDay?: string;
  onMonthChange: (month: Date) => void;
  onSelectDay: (date: string) => void;
  variant?: 'draft' | 'browse' | 'manage';
  /** The brackets the matches come from, for team logos and the game picture. */
  brackets?: BracketDraft[];
}) {
  const manage = variant === 'manage';
  const slotColors = new Map([...events.keys()].sort().flatMap(date => events.get(date) ?? [])
    .map((match, index) => [match.id, index % SLOT_COLORS]));
  const bracketOf = new Map(brackets.flatMap(bracket => bracket.matches.map(match => [match.id, bracket] as const)));
  const mixed = new Set(brackets.map(publicationGameKey)).size > 1;
  const gameArt = (bracket?: BracketDraft) => bracket && FAIR_PLAY_GAMES.find(game => `game-${game.id}` === publicationGameKey(bracket))?.image;
  const today = manilaToday();
  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();
  const firstWeekday = month.getUTCDay();
  const days = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return <div className={`draft-calendar schedule-month-${variant}`}>
    <div className="draft-calendar-header">
      <h3 aria-live="polite">{monthLabel.format(month)}</h3>
      <div>
        <button type="button" className="arena-outline" onClick={() => onMonthChange(calendarMonth(today))}>Today</button>
        <button type="button" className="quiet-icon-button" aria-label="Previous month" onClick={() => onMonthChange(new Date(Date.UTC(year, monthIndex - 1, 1)))}><ChevronLeft size={18} /></button>
        <button type="button" className="quiet-icon-button" aria-label="Next month" onClick={() => onMonthChange(new Date(Date.UTC(year, monthIndex + 1, 1)))}><ChevronRight size={18} /></button>
      </div>
    </div>
    <div className="draft-calendar-grid" role="group" aria-label={monthLabel.format(month)}>
      {weekdays.map(day => <span className="draft-calendar-weekday" key={day}>
        {manage && <span className="schedule-weekday-full">{day}</span>}
        <span className={manage ? 'schedule-weekday-short' : undefined}>{day.slice(0, 3)}</span>
      </span>)}
      {Array.from({ length: Math.ceil((days + firstWeekday) / 7) * 7 }, (_, index) => {
        const day = index - firstWeekday + 1;
        if (day < 1 || day > days) return <span key={index} className="draft-calendar-blank" aria-hidden="true" />;
        const date = new Date(Date.UTC(year, monthIndex, day));
        const key = date.toISOString().slice(0, 10);
        const entries = events.get(key) ?? [];
        // The cell previews teams: live first, then matches whose teams are known, then "to be determined" (time order within each).
        const rank = (match: Match) => match.status === 'live' ? 0 : !match.lobby && (match.team1 && !match.team1.isBye || match.team2 && !match.team2.isBye) ? 1 : 2;
        const previews = [...entries].sort((a, b) => rank(a) - rank(b)).slice(0, PREVIEW_LIMIT);
        return <button type="button" key={key} className="draft-calendar-day" onClick={() => onSelectDay(key)} aria-haspopup="dialog"
          aria-pressed={selectedDay ? key === selectedDay : undefined} aria-current={key === today ? 'date' : undefined} aria-label={`${dayLabel.format(date)}${entries.length ? `, ${entries.length} scheduled` : ''}`}>
          {manage ? <span className="schedule-date-line">
              <span className="draft-calendar-date">{day}</span>
              {entries.length > 0 && <span className="schedule-calendar-count" aria-hidden="true">{entries.length} <span>{entries.length === 1 ? 'match' : 'matches'}</span></span>}
            </span> : <span className="draft-calendar-date">{day}</span>}
          {previews.map((match, slot) => {
            const start = timeOrder(match.scheduledTime || '');
            const time = manage ? scheduleTimeLabel(match) : clockLabel(start);
            const name = matchName(match);
            const bracket = bracketOf.get(match.id);
            const art = mixed ? gameArt(bracket) : undefined;
            const a = sideOf(match.team1, bracket), b = sideOf(match.team2, bracket);
            // The draft calendar in Bracket Studio is narrow and keeps one colour per match; the schedule pages show crests.
            const teams = variant !== 'draft' && !match.lobby && (a.known || b.known);
            const title = `${scheduleTimeLabel(match)} · ${[mixed && bracket?.gameName, scheduleMatchTitle(match)].filter(Boolean).join(' · ')}`;
            if (teams) return <span className={`schedule-slot is-faceoff${manage ? ' schedule-match-preview' : ''}`} data-status={match.status}
              key={match.id} title={title} style={{ '--slot-i': day + slot } as React.CSSProperties}>
              {art && <img className="schedule-slot-game" src={art} alt="" />}
              <span className="schedule-slot-crests"><Crest side={a} size="xs" /><Crest side={b} size="xs" /></span>
              <span className="schedule-slot-label">
                <time>{time}</time>
                {manage && <strong>{a.monogram} vs {b.monogram}</strong>}
              </span>
              <time className="schedule-slot-compact">{clock24(start)}</time>
            </span>;
            return <span className={`schedule-slot${manage ? ' schedule-match-preview' : ''}`} data-schedule-color={slotColors.get(match.id)}
              key={match.id} title={title} style={{ '--slot-i': day + slot } as React.CSSProperties}>
              {art && <img className="schedule-slot-game" src={art} alt="" />}
              <span className="schedule-slot-label">
                <time>{time}</time>
                {manage ? <strong>{match.lobby || match.team1 || match.team2 ? scheduleMatchTitle(match) : name}</strong> : <> · {name}</>}
              </span>
              <time className="schedule-slot-compact">{clock24(start)}</time>
            </span>;
          })}
          {entries.length > PREVIEW_LIMIT && <span className="schedule-match-more">+{entries.length - PREVIEW_LIMIT} more</span>}
        </button>;
      })}
    </div>
  </div>;
}
