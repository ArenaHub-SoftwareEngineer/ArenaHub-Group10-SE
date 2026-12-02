import React, { useEffect, useRef, useState } from 'react';
import { manilaToday, scheduleDate, timeOrder } from '../../lib/calendar';
import type { BracketDraft, Match } from '../../lib/types';
import { ChevronDown, ChevronLeft, ChevronRight, Download, FileSpreadsheet, Image as ImageIcon, Maximize2, Minimize2 } from '../ui/Icons';
import { scheduleRows, scheduleWorkbook } from '../../lib/scheduleExport';
import { downloadScheduleImage } from '../../lib/scheduleImage';
import { useToast } from '../ui/Toast';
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
 * A month of matches. Every entry looks the same: the two crests (a dashed "?" while a team is not known yet),
 * the start time, then the teams ("CLA vs CAIS") or the match name ("Match 15") on a second line. With brackets
 * from more than one game, each entry also carries its game's picture. The schedule pages add Download (image or
 * Excel) and Full screen to the header.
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
  const tools = variant !== 'draft';
  const { showToast } = useToast();
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const [full, setFull] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const sync = () => setFull(Boolean(rootRef.current) && document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void rootRef.current?.requestFullscreen().then(() => showToast('Full screen. Press Esc to leave.', 'info'))
      .catch(() => showToast('This browser blocked full screen.', 'error'));
  };
  const bracketOf = new Map(brackets.flatMap(bracket => bracket.matches.map(match => [match.id, bracket] as const)));
  const mixed = new Set(brackets.map(publicationGameKey)).size > 1;
  const gameArt = (bracket?: BracketDraft) => bracket && FAIR_PLAY_GAMES.find(game => `game-${game.id}` === publicationGameKey(bracket))?.image;
  const today = manilaToday();
  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();
  const firstWeekday = month.getUTCDay();
  const days = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  // Downloads cover the whole schedule shown (every month), not just the month on screen.
  const scheduled = [...events.keys()].sort().flatMap(day => (events.get(day) ?? []).map(match => ({ day, match, bracket: bracketOf.get(match.id) })));
  const games = [...new Set(brackets.map(bracket => bracket.gameName).filter(Boolean))];
  const exportTitle = games.length === 1 ? `${games[0]} schedule` : 'ArenaHub match schedule';
  const slug = (games.length === 1 ? games[0] : 'all-games').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const count = `${scheduled.length} ${scheduled.length === 1 ? 'match' : 'matches'}`;
  async function download(kind: 'image' | 'excel') {
    if (menuRef.current) menuRef.current.open = false;
    if (!scheduled.length) { showToast('There are no match times to download yet.', 'error'); return; }
    if (kind === 'excel') {
      const ids = new Set(scheduled.map(entry => entry.match.id));
      const rows = scheduleRows(brackets, publicationGameKey, Date.now()).filter(row => ids.has(row.id));
      const file = new Blob([scheduleWorkbook(rows) as Uint8Array<ArrayBuffer>], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(file);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `arenahub-schedule-${slug}.xlsx`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast(`Excel file with ${rows.length} ${rows.length === 1 ? 'match' : 'matches'} downloaded.`, 'success');
      return;
    }
    if (!rootRef.current || saving) return;
    setSaving(true);
    try {
      await downloadScheduleImage(scheduled, rootRef.current, exportTitle, `${count} · Manila time`, `arenahub-schedule-${slug}.png`);
      showToast(`Schedule image with ${count} downloaded.`, 'success');
    } catch (error) { showToast(error instanceof Error ? error.message : 'The schedule image could not be made.', 'error'); }
    finally { setSaving(false); }
  }

  return <div ref={rootRef} className={`draft-calendar schedule-month-${variant}${full ? ' is-fullscreen' : ''}`}>
    <div className="draft-calendar-header">
      <h3 aria-live="polite">{monthLabel.format(month)}</h3>
      <div>
        <button type="button" className="arena-outline" onClick={() => onMonthChange(calendarMonth(today))}>Today</button>
        <button type="button" className="quiet-icon-button" aria-label="Previous month" onClick={() => onMonthChange(new Date(Date.UTC(year, monthIndex - 1, 1)))}><ChevronLeft size={18} /></button>
        <button type="button" className="quiet-icon-button" aria-label="Next month" onClick={() => onMonthChange(new Date(Date.UTC(year, monthIndex + 1, 1)))}><ChevronRight size={18} /></button>
        {tools && <>
          <details ref={menuRef} className="schedule-download">
            <summary className="arena-outline" aria-busy={saving}><Download size={16} aria-hidden="true" /> {saving ? 'Making image...' : 'Download'} <ChevronDown size={14} aria-hidden="true" /></summary>
            <div className="schedule-download-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => void download('image')}><ImageIcon size={18} aria-hidden="true" /><span><strong>Image (.png)</strong><small>Share in a group chat</small></span></button>
              <button type="button" role="menuitem" onClick={() => void download('excel')}><FileSpreadsheet size={18} aria-hidden="true" /><span><strong>Excel (.xlsx)</strong><small>Sort, filter or print</small></span></button>
            </div>
          </details>
          <button type="button" className="arena-outline" aria-pressed={full} onClick={toggleFull}>
            {full ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />} {full ? 'Exit full screen' : 'Full screen'}
          </button>
        </>}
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
            const bracket = bracketOf.get(match.id);
            const art = mixed ? gameArt(bracket) : undefined;
            const a = sideOf(match.team1, bracket), b = sideOf(match.team2, bracket);
            // One look for every match: crests, start time, then who plays (or the match name while nobody is known).
            const who = match.lobby ? `${match.lobby.squads} squads` : a.known || b.known ? `${a.monogram} vs ${b.monogram}` : matchName(match);
            const title = `${scheduleTimeLabel(match)} · ${[mixed && bracket?.gameName, scheduleMatchTitle(match), matchName(match)].filter(Boolean).join(' · ')}`;
            return <span className={`schedule-slot is-faceoff${manage ? ' schedule-match-preview' : ''}`} data-status={match.status}
              key={match.id} title={title} style={{ '--slot-i': day + slot } as React.CSSProperties}>
              {art && <img className="schedule-slot-game" src={art} alt="" />}
              {!match.lobby && <span className="schedule-slot-crests"><Crest side={a} size="xs" /><Crest side={b} size="xs" /></span>}
              <span className="schedule-slot-label">
                <time>{clockLabel(start)}</time>
                <strong>{who}</strong>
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
