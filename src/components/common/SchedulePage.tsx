import React, { useState } from 'react';
import type { BracketDraft, Match } from '../../lib/types';
import { manilaToday } from '../../lib/calendar';
import { isScheduleMatch } from '../../lib/streamSchedule';
import { ArrowRight, CalendarDays, Edit2, Layers } from '../ui/Icons';
import { Modal } from '../ui/Modal';
import { calendarMonth, MatchCalendar, scheduleDayTitle, scheduledMatchesByDay } from './MatchCalendar';
import { FaceOff, ScheduleDayView } from './ScheduleDay';
import { publicationGameKey } from '../../lib/bracketPublication';
import { FAIR_PLAY_GAMES } from '../../lib/fairPlayGames';
import './schedule.css';

export function PublishedScheduleDialog({ open, onClose, bracket, onSelect, onManage }: {
  open: boolean;
  onClose: () => void;
  bracket?: BracketDraft;
  onSelect: (match: Match) => void;
  onManage?: (id: string) => void;
}) {
  const [date, setDate] = useState('');
  const close = () => { setDate(''); onClose(); };
  return <Modal open={open} title={date ? scheduleDayTitle(date) : 'Match schedule'}
    className={date ? 'schedule-day-dialog' : 'viewer-schedule-dialog'} onClose={close}
    description={bracket ? `${bracket.title} · Manila time` : 'Manila time'}>
    {open && bracket && <>
      {onManage && !date && <div className="page-actions schedule-dialog-actions"><button type="button" className="arena-outline"
        onClick={() => { close(); onManage(bracket.id); }}><Edit2 size={16} /> Manage schedule</button></div>}
      <PublishedCalendar key={bracket.id} brackets={[bracket]} onSelect={match => { close(); onSelect(match); }} dialog={{ date, onDateChange: setDate }} />
    </>}
    {open && !bracket && <p className="schedule-empty">No published schedule is available for this bracket.</p>}
  </Modal>;
}

function PublishedCalendar({ brackets, onSelect, dialog, hero }: {
  brackets: BracketDraft[];
  onSelect: (match: Match) => void;
  dialog?: { date: string; onDateChange: (date: string) => void };
  /** Shows the next (or live) match as a 3D crest face-off above the month. */
  hero?: boolean;
}) {
  const today = manilaToday();
  const events = scheduledMatchesByDay(brackets.flatMap(bracket => bracket.matches).filter(isScheduleMatch), today);
  const dates = [...events.keys()].sort();
  const first = dates.find(date => date >= today) ?? dates.at(-1) ?? today;
  const [chosenMonth, setMonth] = useState<Date>();
  const month = chosenMonth ?? calendarMonth(first);
  const [date, setDate] = useState('');
  const selectedDate = dialog?.date ?? date;
  const selectDate = dialog?.onDateChange ?? setDate;
  const dayMatches = events.get(selectedDate) ?? [];
  const stepTo = (day: string) => { selectDate(day); setMonth(calendarMonth(day)); };
  const agenda = <ScheduleDayView date={selectedDate} dates={dates} onDateChange={stepTo} matches={dayMatches}
    brackets={brackets} today={today} onWatch={onSelect} />;

  if (dialog && selectedDate) return <>
    <button type="button" className="arena-outline schedule-back" onClick={() => selectDate('')}>Back to calendar</button>
    {agenda}
  </>;

  if (!dates.length) return <div className="schedule-empty schedule-empty-panel">
    <CalendarDays size={24} aria-hidden="true" /><strong>No match times published yet</strong>
  </div>;

  return <>
    {hero && <ScheduleUpNext brackets={brackets} onOpenDay={stepTo} onWatch={onSelect} />}
    <MatchCalendar variant="browse" month={month} events={events} selectedDay={selectedDate} onSelectDay={selectDate} onMonthChange={setMonth} brackets={brackets} />
    {!dialog && <Modal open={Boolean(date)} title={date ? scheduleDayTitle(date) : 'Match schedule'} description="Manila time"
      className="schedule-day-dialog" onClose={() => setDate('')}>{agenda}</Modal>}
  </>;
}

/** The live match, else the next unfinished one, as a 3D crest face-off. Used by the viewer and admin schedules. */
export function ScheduleUpNext({ brackets, onOpenDay, onWatch }: {
  brackets: BracketDraft[];
  onOpenDay?: (date: string) => void;
  onWatch?: (match: Match) => void;
}) {
  const today = manilaToday();
  const events = scheduledMatchesByDay(brackets.flatMap(bracket => bracket.matches).filter(isScheduleMatch), today);
  const entries = [...events.keys()].sort().flatMap(day => (events.get(day) ?? []).map(match => ({ day, match })));
  const next = entries.find(entry => entry.match.status === 'live')
    ?? entries.find(entry => entry.day >= today && entry.match.status !== 'completed');
  if (!next) return null;
  const bracket = brackets.find(item => item.matches.some(match => match.id === next.match.id));
  return <section className="schedule-upnext" aria-label={next.match.status === 'live' ? 'Live now' : 'Up next'}>
    <header>
      <h2>{next.match.status === 'live' ? 'Live now' : 'Up next'}</h2>
      {onOpenDay && <button type="button" className="arena-outline arena-sm" onClick={() => onOpenDay(next.day)}>
        {scheduleDayTitle(next.day)} <ArrowRight size={14} aria-hidden="true" />
      </button>}
    </header>
    <FaceOff match={next.match} bracket={bracket} spin={0} past={false} onWatch={onWatch} />
  </section>;
}

const SHORT_GAME_NAME: Record<string, string> = {
  'game-mlbb': 'MLBB', 'game-dota2': 'Dota 2', 'game-codm-mp': 'CODM Multiplayer', 'game-codm-br': 'CODM Battle Royale',
};

const ALL = 'all';

/** One game at a time, so the calendar never mixes MLBB, Dota 2 and CODM together. */
export function SchedulePage({ brackets, onSelect, onManage, selectedId, onSelectGame }: {
  brackets: BracketDraft[];
  onSelect: (match: Match) => void;
  onManage?: (id?: string) => void;
  selectedId?: string | null;
  onSelectGame?: (id: string) => void;
}) {
  const [picked, setPicked] = useState(selectedId || '');
  const chosen = selectedId ?? picked;
  const all = chosen === ALL;
  const selected = all ? undefined : brackets.find(bracket => bracket.id === chosen) ?? brackets[0];
  const visible = all ? brackets : selected ? [selected] : [];
  const choose = (id: string) => { setPicked(id); onSelectGame?.(id); };
  return <div className="module-page schedule-page">
    <header className="dashboard-page-heading with-actions">
      <div>
        <h1>Match schedule</h1>
        <p>{selected ? `${selected.gameName} · Manila time` : 'Every game · Manila time'}</p>
      </div>
      {onManage && <div className="page-actions">
        <button type="button" className="arena-primary" onClick={() => onManage(selected?.id)}><Edit2 size={16} /> Manage schedule</button>
      </div>}
    </header>
    {brackets.length > 1 && <nav className="bracket-game-tabs" aria-label="Choose game">
      {brackets.map(bracket => {
        const key = publicationGameKey(bracket);
        const art = FAIR_PLAY_GAMES.find(game => `game-${game.id}` === key)?.image;
        const active = bracket.id === selected?.id;
        return <button key={bracket.id} type="button" className={`bracket-game-tab${active ? ' is-active' : ''}`}
          aria-current={active ? 'page' : undefined} title={bracket.title} onClick={() => choose(bracket.id)}>
          {art ? <img src={art} alt="" /> : <span className="bracket-game-tab-blank" />}
          <span>{SHORT_GAME_NAME[key] || bracket.gameName}</span>
        </button>;
      })}
      <button type="button" className={`bracket-game-tab schedule-all-tab${all ? ' is-active' : ''}`} aria-current={all ? 'page' : undefined}
        onClick={() => choose(ALL)}>
        <span className="bracket-game-tab-blank"><Layers size={18} aria-hidden="true" /></span>
        <span>All games</span>
      </button>
    </nav>}
    {visible.length
      ? <PublishedCalendar key={all ? ALL : visible[0].id} brackets={visible} onSelect={onSelect} hero />
      : <p className="schedule-empty">No published schedule yet.</p>}
  </div>;
}
