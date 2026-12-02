import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import type { BracketDraft } from '../../lib/types';
import { manilaToday } from '../../lib/calendar';
import { publicationGameKey } from '../../lib/bracketPublication';
import { FAIR_PLAY_GAMES } from '../../lib/fairPlayGames';
import { countdown } from '../../lib/adminInsights';
import { dayLabel, scheduleRows, scheduleText, scheduleWorkbook, STATE_WORD, type ScheduleRow } from '../../lib/scheduleExport';
import { Check, ChevronRight, Copy, Download, Search, X } from '../ui/Icons';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';
import { useCalm } from '../../lib/useCalm';
import { useStagePalette } from '../three/useStageGate';
import { ScheduleDays, type RibbonDay } from '../three/ScheduleDays';
import './scheduleSheet.css';

/** One colour per game, the same in the 3D ribbon, the chips and the rows. */
const GAMES = [
  { key: 'game-mlbb', short: 'MLBB', name: 'Mobile Legends', tone: 'info' },
  { key: 'game-dota2', short: 'Dota 2', name: 'Dota 2', tone: 'danger' },
  { key: 'game-codm-mp', short: 'CODM MP', name: 'CODM Multiplayer', tone: 'warning' },
  { key: 'game-codm-br', short: 'CODM BR', name: 'CODM Battle Royale', tone: 'violet' },
] as const;
type Tone = typeof GAMES[number]['tone'];
const TBA = 'tba';
const ALL = 'all';
const EASE = [0.16, 1, 0.3, 1] as const;

const art = (key: string) => FAIR_PLAY_GAMES.find(game => `game-${game.id}` === key)?.image;
const toneOf = (key: string): Tone | 'muted' => GAMES.find(game => game.key === key)?.tone ?? 'muted';

/** Copies text, falling back to a hidden text box when the Clipboard API is blocked (it is inside some dialogs and browsers). */
async function copyText(text: string, from: HTMLElement | null) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  Object.assign(area.style, { position: 'fixed', top: '0', left: '0', opacity: '0', pointerEvents: 'none' });
  // Inside a modal <dialog> only the dialog can take focus, so the text box must live there.
  (from?.closest('dialog') ?? document.body).appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  area.remove();
  from?.focus();
  return ok;
}

/**
 * The published schedule as a poster-style pop-up: pick a game, pick a day on the 3D ribbon, read the day as a clean
 * list, then copy it as chat-ready text or download it as an Excel file. Selecting a match opens it.
 */
export function ScheduleSheet({ open, brackets, now, startAt, onClose, onOpenMatch }: {
  open: boolean; brackets: BracketDraft[]; now: number;
  /** Where the sheet opens: a day, "tba" for matches without a time, or nothing for the best day. */
  startAt?: string;
  onClose: () => void; onOpenMatch: (matchId: string) => void;
}) {
  const { showToast } = useToast();
  const calm = useCalm();
  const palette = useStagePalette();
  const [game, setGame] = useState('');
  const [query, setQuery] = useState('');
  const [day, setDay] = useState(ALL);
  const [copied, setCopied] = useState(false);

  const rows = useMemo(() => scheduleRows(brackets, publicationGameKey, now), [brackets, now]);
  const needle = query.trim().toLowerCase();
  const hit = (row: ScheduleRow) => !needle || `${row.team1} ${row.team2} ${row.game} ${row.gameShort} ${row.round} ${row.match} ${row.event}`.toLowerCase().includes(needle);
  const matches = (row: ScheduleRow) => (!game || row.gameKey === game) && hit(row);
  const shown = rows.filter(matches);
  const games = GAMES.filter(item => rows.some(row => row.gameKey === item.key));
  const dayKeys = [...new Set(rows.map(row => row.day).filter(Boolean))] as string[];
  const today = manilaToday(new Date(now));
  const untimed = shown.filter(row => !row.day || !row.time).length;

  // Open on the requested day, else today, else the first day that still has matches to play.
  useEffect(() => {
    if (!open) return;
    setCopied(false);
    if (startAt) { setDay(startAt); return; }
    const next = rows.find(row => row.day && (row.state === 'next' || row.state === 'live' || row.state === 'late'));
    setDay(dayKeys.includes(today) ? today : next?.day ?? dayKeys[0] ?? ALL);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startAt]);

  const ribbon: RibbonDay[] = dayKeys.map(key => {
    const label = dayLabel(key).split(', ');
    return {
      key, weekday: label[0], date: label.slice(1).join(', '), today: key === today,
      count: shown.filter(row => row.day === key).length,
      columns: games.map(item => ({ color: palette[item.tone], count: rows.filter(row => row.day === key && row.gameKey === item.key && hit(row)).length, dim: Boolean(game && game !== item.key) })),
    };
  });

  const visible = day === ALL ? shown : day === TBA ? shown.filter(row => !row.day || !row.time) : shown.filter(row => row.day === day && row.time);
  const groups = visible.reduce<{ key: string; rows: ScheduleRow[] }[]>((list, row) => {
    const key = row.day && row.time ? row.day : TBA;
    const last = list[list.length - 1];
    if (last?.key === key) last.rows.push(row); else list.push({ key, rows: [row] });
    return list;
  }, []);
  const scopeLabel = day === ALL ? 'All days' : day === TBA ? 'Time to be announced' : dayLabel(day, true);
  const gameLabel = GAMES.find(item => item.key === game)?.name;
  const title = `ArenaHub schedule · ${[gameLabel || 'All games', scopeLabel].join(' · ')}`;

  async function copy(event: React.MouseEvent<HTMLButtonElement>) {
    const ok = await copyText(scheduleText(visible, title), event.currentTarget);
    if (ok) { setCopied(true); window.setTimeout(() => setCopied(false), 2200); showToast(`Copied ${visible.length} ${visible.length === 1 ? 'match' : 'matches'}. Paste it into any chat.`, 'success'); }
    else showToast('This browser blocked copying. Use Download Excel instead.', 'error');
  }

  function download() {
    const file = new Blob([scheduleWorkbook(visible) as Uint8Array<ArrayBuffer>], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    const slug = [gameLabel || 'all-games', day === ALL ? 'all-days' : day === TBA ? 'no-time' : day].join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    anchor.href = url;
    anchor.download = `arenahub-schedule-${slug}.xlsx`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(`Excel file with ${visible.length} ${visible.length === 1 ? 'match' : 'matches'} downloaded.`, 'success');
  }

  return <Modal open={open} title="Schedule" className="sch-dialog" onClose={onClose}
    description={`${shown.length} ${shown.length === 1 ? 'match' : 'matches'} · ${dayKeys.length} ${dayKeys.length === 1 ? 'day' : 'days'} · Manila time`}>
    <div className="sch">
      <div className="sch-bar">
        <div className="sch-games" role="group" aria-label="Filter by game">
          <button type="button" className="sch-game is-all" aria-pressed={!game} onClick={() => setGame('')}>All games</button>
          {games.map(item => <button key={item.key} type="button" className={`sch-game is-${item.tone}`} aria-pressed={game === item.key} onClick={() => setGame(game === item.key ? '' : item.key)}>
            {art(item.key) ? <img src={art(item.key)} alt="" /> : <i aria-hidden="true" />}{item.short}
          </button>)}
        </div>
        <label className="sch-search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search teams or rounds</span>
          <input type="search" placeholder="Search teams or rounds" value={query} onChange={event => setQuery(event.target.value)} />
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}><X size={14} /></button>}
        </label>
      </div>

      {dayKeys.length > 0 && <ScheduleDays days={ribbon} selected={day} onSelect={setDay} slab={palette.surface} slabOn={palette.brand} />}

      <div className="sch-scope" role="group" aria-label="More views">
        <button type="button" className="sch-scope-chip" aria-pressed={day === ALL} onClick={() => setDay(ALL)}>All days <b>{shown.length}</b></button>
        {untimed > 0 && <button type="button" className="sch-scope-chip is-warning" aria-pressed={day === TBA} onClick={() => setDay(TBA)}>No time yet <b>{untimed}</b></button>}
        <span className="sch-scope-now" aria-live="polite"><strong>{scopeLabel}</strong> · {visible.length} {visible.length === 1 ? 'match' : 'matches'}</span>
      </div>

      <div className="sch-list" tabIndex={-1}>
        {/* A new key per view remounts the list, so it slides in fresh without waiting on an exit animation. */}
        <motion.div key={`${day}|${game}|${needle}`} initial={calm ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: EASE }}>
            {groups.length ? groups.map(group => <section key={group.key} className="sch-group" aria-label={group.key === TBA ? 'Time to be announced' : dayLabel(group.key, true)}>
              {day === ALL && <h3 className="sch-group-head">{group.key === TBA ? 'Time to be announced' : dayLabel(group.key, true)}<span>{group.rows.length}</span></h3>}
              <ol>
                {group.rows.map((row, i) => <motion.li key={row.id} initial={calm ? false : { opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 10) * 0.025, duration: 0.35, ease: EASE }}>
                  <button type="button" className={`sch-row is-${row.state}`} onClick={() => onOpenMatch(row.id)}>
                    <span className="sch-time">{row.time ?? '--:--'}</span>
                    <span className={`sch-art is-${toneOf(row.gameKey)}`}>{art(row.gameKey) ? <img src={art(row.gameKey)} alt="" loading="lazy" /> : null}</span>
                    <span className="sch-teams"><strong>{row.lobby ? <>{row.team1} <i>in one lobby</i></> : <>{row.team1} <i>vs</i> {row.team2}</>}</strong><small>{row.gameShort} · {row.round}{row.format ? ` · ${row.format}` : ''}</small></span>
                    <span className="sch-state">
                      {row.state === 'live' ? <span className="sch-pill is-live"><i />Live {row.score}</span>
                        : row.state === 'done' ? <span className="sch-pill is-done">Final {row.score}</span>
                        : row.state === 'late' && row.at ? <span className="sch-pill is-late">{countdown(row.at, now)}</span>
                        : row.state === 'alert' ? <span className="sch-pill is-late">{STATE_WORD.alert}</span>
                        : row.at ? <span className="sch-pill">{countdown(row.at, now)}</span> : <span className="sch-pill">No time</span>}
                    </span>
                    <ChevronRight size={16} className="sch-go" aria-hidden="true" />
                  </button>
                </motion.li>)}
              </ol>
            </section>) : <p className="sch-empty">{rows.length ? 'No match fits this filter.' : 'No bracket has been published yet.'}</p>}
        </motion.div>
      </div>

      <footer className="sch-foot">
        <p>Exports what is listed: <strong>{visible.length} {visible.length === 1 ? 'match' : 'matches'}</strong></p>
        <div>
          <button type="button" className="arena-outline" disabled={!visible.length} onClick={copy}>{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied ? 'Copied' : 'Copy as text'}</button>
          <button type="button" className="arena-primary" disabled={!visible.length} onClick={download}><Download size={16} aria-hidden="true" />Download Excel</button>
        </div>
      </footer>
    </div>
  </Modal>;
}
