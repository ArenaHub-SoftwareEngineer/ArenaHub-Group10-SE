import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { BracketDraft, Match } from '../../lib/types';
import { bracketScheduleLabel, manilaToday, scheduleDate, timeOrder } from '../../lib/calendar';
import { scheduleTimeLabel } from '../../lib/matchTiming';
import { upcomingOrder, watchGames, type WatchCard } from '../../lib/watchCards';
import { isWatchableLiveMatch } from '../../lib/streamUtils';
import { MultiMatchViewer } from './MultiMatchViewer';
import { WatchCardView, cardTitle } from './WatchCardView';
import { BroadcastIllustration, CalendarIllustration } from '../ui/Illustrations';
import { LayoutGrid } from 'lucide-react';
import { CalendarDays, ChevronLeft, ChevronRight, Eye, GitBranch, Play, Radio } from '../ui/Icons';
import { CollegeLogo } from '../common/CollegeLogo';
import { startsAt } from '../../lib/adminInsights';
import { useNow } from '../admin/SystemLog';
import { Modal } from '../ui/Modal';
import { formatViewers, useViewerCounts } from '../../lib/presence';
import { useCalm } from '../../lib/useCalm';
import { ChannelWall, type Channel } from '../three/ChannelWall';
import './matchCenter.css';

type Filter = 'all' | 'live' | 'upcoming' | string;
const ADVANCE_MS = 8000;
const EASE = [0.16, 1, 0.3, 1] as const;
const GAME_SHORT: Record<string, string> = { mlbb: 'MLBB', dota2: 'Dota 2', 'codm-mp': 'CODM MP', 'codm-br': 'CODM BR', codm: 'CODM' };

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

/**
 * Match center in the poster language of Home: a 3D wall of channels (live first, then what starts next) beside the
 * picked channel's poster title and one Watch button, a ticker, then numbered shelves of match cards. Multi-view
 * (several live matches side by side) only appears when two or more matches are on air, where it is useful.
 */
export function CurrentLiveView({ brackets, initialGame, onSelectMatch }: {
  brackets: BracketDraft[];
  initialGame?: string | null;
  onSelectMatch: (match: Match, game: string) => void;
}) {
  const calm = useCalm();
  const games = useMemo(() => watchGames(brackets), [brackets]);
  const [filter, setFilter] = useState<Filter>(initialGame || 'all');
  const [pending, setPending] = useState<WatchCard | null>(null);
  const [multiOpen, setMultiOpen] = useState(false);
  const [active, setActive] = useState(0);
  const held = useRef(false);

  const all = games.flatMap(game => game.cards);
  const inScope = filter === 'all' || filter === 'live' || filter === 'upcoming' ? all : games.find(g => g.id === filter)?.cards ?? [];
  const live = inScope.filter(c => c.state === 'live');
  const waiting = inScope.filter(c => c.state === 'waiting');
  const upcoming = inScope.filter(c => c.state === 'upcoming').sort(upcomingOrder);
  const allLive = all.filter(c => c.state === 'live');
  const totalLive = allLive.length;
  const totalNext = all.filter(c => c.state === 'waiting' || c.state === 'upcoming').length;
  // Featured: everything live, then matches about to go live, topped up with the next scheduled ones.
  const featured = useMemo(() => [...all.filter(c => c.state === 'live'), ...all.filter(c => c.state === 'waiting'), ...all.filter(c => c.state === 'upcoming').sort(upcomingOrder)].slice(0, 7),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [games]);
  const viewerCounts = useViewerCounts(allLive.map(c => c.match.id));
  const watchable = all.filter(card => !card.match.lobby && isWatchableLiveMatch(card.match));
  const open = (card: WatchCard) => card.state === 'live' ? onSelectMatch(card.match, card.gameId) : setPending(card);
  const count = featured.length;
  const go = (step: number) => setActive(i => (i + step + count) % Math.max(count, 1));
  useEffect(() => { if (active >= count) setActive(0); }, [count, active]);
  useEffect(() => {
    if (count < 2 || calm) return;
    const id = window.setInterval(() => { if (!held.current) setActive(i => (i + 1) % count); }, ADVANCE_MS);
    return () => window.clearInterval(id);
  }, [count, calm]);

  const channels = useMemo<Channel[]>(() => featured.map(card => ({
    key: card.match.id, image: card.image, live: card.state === 'live',
    game: [GAME_SHORT[card.gameId] || card.gameLabel, card.mode].filter(Boolean).join(' · '),
    title: card.match.lobby ? cardTitle(card.match) : `${card.match.team1?.name || 'TBD'} vs ${card.match.team2?.name || 'TBD'}`,
    status: card.state === 'live' ? `${card.match.roundName}${card.match.lobby ? '' : ` · ${card.match.score.team1Score}–${card.match.score.team2Score}`}`
      : card.state === 'waiting' && (startsAt(card.match) ?? 0) <= Date.now() ? 'Starting soon' : whenLabel(card.match),
  })), [featured]);

  const card = featured[active];
  const showLive = filter !== 'upcoming', showUpcoming = filter !== 'live';
  const scopedFilter = games.some(game => game.id === filter) || ['all', 'live', 'upcoming'].includes(filter);
  const nothing = !(showLive && (live.length || waiting.length)) && !(showUpcoming && upcoming.length);
  const ticker = [...allLive, ...all.filter(c => c.state === 'waiting'), ...all.filter(c => c.state === 'upcoming').sort(upcomingOrder)].slice(0, 10);
  let chapter = 0;

  const shelf = (label: string, title: string, icon: React.ReactNode, cards: WatchCard[], id: string, liveDot = false) => cards.length > 0 && <section className="mc-shelf" aria-labelledby={id}>
    <header className="mc-shelf-head">
      <p className="mc-label"><span>{String(++chapter).padStart(2, '0')}</span>{icon}{label}</p>
      <h2 id={id} className="mc-h2">{liveDot && <i className="mc-live-dot" aria-hidden="true" />}
        {/* The mask watches the viewport: the line starts clipped away inside it, so it would never count as visible. */}
        <motion.span className="mc-mask" initial={calm ? false : 'hidden'} whileInView="shown" viewport={{ once: true, amount: 0.6 }}>
          <motion.span className="mc-line" variants={{ hidden: { y: '108%' }, shown: { y: '0%' } }} transition={{ type: 'spring', stiffness: 90, damping: 18 }}>{title}</motion.span>
        </motion.span>
        <span className="mc-count">{cards.length}</span>
      </h2>
    </header>
    <div className="watch-grid">{cards.map((item, i) => <motion.div key={item.match.id} initial={calm ? false : { opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.3 }}
      transition={{ delay: Math.min(i, 6) * 0.05, duration: 0.6, ease: EASE }}><WatchCardView card={item} viewers={viewerCounts[item.match.id]} onOpen={open} /></motion.div>)}</div>
  </section>;

  return <div className={`match-center mc${calm ? ' is-calm' : ''}`}>
    <header className="mc-head">
      <span className="mc-giant" aria-hidden="true">{totalLive ? 'Live' : 'Watch'}</span>
      <div className="mc-title">
        <h1>Match center</h1>
        <p className="mc-summary">
          <span className={totalLive ? 'is-live' : ''}><i aria-hidden="true" />{totalLive ? `${totalLive} live now` : 'Nothing live right now'}</span>
          {totalNext > 0 && <span><CalendarDays size={15} aria-hidden="true" />{totalNext} coming up</span>}
        </p>
      </div>
      {watchable.length >= 2 && <button type="button" className="mc-multi" aria-haspopup="dialog" onClick={() => setMultiOpen(true)}>
        <LayoutGrid size={18} aria-hidden="true" /><span><strong>Watch {Math.min(watchable.length, 4)} at once</strong><small>Multi-view · {watchable.length} live</small></span>
      </button>}
    </header>

    {filter === 'all' && card && <section className="mc-hero" aria-roledescription="carousel" aria-label="Featured matches"
      onMouseEnter={() => { held.current = true; }} onMouseLeave={() => { held.current = false; }}
      onFocus={() => { held.current = true; }} onBlur={() => { held.current = false; }}
      onKeyDown={event => { if (event.key === 'ArrowRight') { event.preventDefault(); go(1); } if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1); } }}>
      <ChannelWall channels={channels} active={active} onSelect={i => i === active ? open(featured[i]) : setActive(i)} />
      <motion.div key={card.match.id} className="mc-info" aria-live="polite" initial={calm ? false : { opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.55, ease: EASE }}>
        <p className="mc-chips-row">
          {card.state === 'live' ? <span className="mc-badge-live"><i />Live</span> : <When match={card.match} waiting={card.state === 'waiting'} />}
          <span className="mc-glass-chip">{GAME_SHORT[card.gameId] || `${card.gameLabel}${card.mode ? ` ${card.mode === 'Battle Royale' ? 'BR' : 'MP'}` : ''}`}</span>
          <span className="mc-glass-chip">{card.match.roundName}</span>
          {card.state === 'live' && (viewerCounts[card.match.id] ?? 0) > 0 && <span className="mc-glass-chip"><Eye size={14} aria-hidden="true" />{formatViewers(viewerCounts[card.match.id])}</span>}
        </p>
        <h2 className="sr-only">{cardTitle(card.match)}</h2>
        <Faceoff match={card.match} calm={calm} score={card.state === 'live' || card.state === 'waiting'} />
        <div className="mc-actions">
          <button type="button" className="arena-primary" onClick={() => open(card)}><Play size={16} aria-hidden="true" />{card.state === 'live' ? 'Watch now' : 'Details'}</button>
        </div>
        {count > 1 && <div className="mc-pager">
          <button type="button" className="mc-arrow" aria-label="Previous match" onClick={() => go(-1)}><ChevronLeft size={20} /></button>
          <div className="mc-dots" role="tablist" aria-label="Choose a featured match">{featured.map((item, i) =>
            <button key={item.match.id} type="button" role="tab" aria-selected={i === active} aria-label={`Show ${cardTitle(item.match)}`} className={item.state === 'live' ? 'is-live' : ''} onClick={() => setActive(i)} />)}</div>
          <button type="button" className="mc-arrow" aria-label="Next match" onClick={() => go(1)}><ChevronRight size={20} /></button>
        </div>}
      </motion.div>
    </section>}

    {ticker.length > 0 && <div className="mc-ticker" aria-hidden="true">
      <div className="mc-ticker-track">
        {[0, 1].map(copy => <span key={copy}>{ticker.map(item => <React.Fragment key={item.match.id}>
          {item.state === 'live' ? <b>Live</b> : <em>{item.state === 'waiting' ? 'Soon' : whenLabel(item.match)}</em>}
          {GAME_SHORT[item.gameId] || item.gameLabel} · {cardTitle(item.match)}{item.state === 'live' && !item.match.lobby ? ` ${item.match.score.team1Score}–${item.match.score.team2Score}` : ''}<i />
        </React.Fragment>)}</span>)}
      </div>
    </div>}

    <div className="ah-chips mc-chips" role="group" aria-label="Filter matches">
      {[{ id: 'all', label: 'All' }, { id: 'live', label: 'Live now' }, { id: 'upcoming', label: 'Upcoming' }].map(chip =>
        <button key={chip.id} type="button" className="ah-chip" aria-pressed={filter === chip.id} onClick={() => setFilter(chip.id)}>{chip.id === 'live' && <i className="watch-chip-dot" aria-hidden="true" />}{chip.label}</button>)}
      <span className="ah-chips-divider" aria-hidden="true" />
      {games.map(game => <button key={game.id} type="button" className="ah-chip" aria-pressed={filter === game.id} onClick={() => setFilter(game.id)}>
        {game.image && <img src={game.image} alt="" className="ah-chip-img" />}{game.label}
        {game.cards.some(c => c.state === 'live') && <i className="watch-chip-dot" aria-label="has live matches" />}
      </button>)}
    </div>

    {showLive && shelf('On air', 'Live now', <Radio size={15} aria-hidden="true" />, live, 'shelf-live', true)}
    {showLive && shelf('Teams are in', 'Starting soon', <Radio size={15} aria-hidden="true" />, waiting, 'shelf-waiting')}
    {showUpcoming && shelf('On the schedule', 'Up next', <CalendarDays size={15} aria-hidden="true" />, upcoming, 'shelf-upcoming')}
    {nothing && <div className="ah-empty">
      {filter === 'upcoming' ? <CalendarIllustration /> : <BroadcastIllustration />}
      <h3>{!scopedFilter ? 'Game unavailable' : filter === 'all' ? 'No matches to show' : filter === 'live' ? 'No live matches' : 'No matches for this filter'}</h3>
      <p>{filter === 'live' || filter === 'all' ? 'Live broadcasts appear here the moment an organizer starts a match.' : 'Published matches for this choice will appear here.'}</p>
      {filter !== 'all' && <button type="button" className="arena-outline" onClick={() => setFilter('all')}>Show all matches</button>}
    </div>}

    <MultiMatchViewer open={multiOpen} onClose={() => setMultiOpen(false)}
      entries={all.filter(item => !item.match.lobby).map(item => ({ match: item.match, gameName: item.gameLabel, bracketTitle: item.bracket.title, gameId: item.gameId, image: item.image }))} onSelectMatch={onSelectMatch} />

    <Modal open={pending !== null} onClose={() => setPending(null)} className="mc-pend-dialog"
      title={pending?.match.status === 'completed' ? 'Match ended' : 'Not live yet'}>
      {pending && <div className="mc-pend">
        <div className="mc-pend-art" aria-hidden="true">{pending.image && <img src={pending.image} alt="" />}</div>
        <p className="mc-chips-row">
          <span className="mc-glass-chip">{GAME_SHORT[pending.gameId] || pending.gameLabel}</span>
          <span className="mc-glass-chip">{pending.match.roundName}</span>
          {pending.match.matchFormat && <span className="mc-glass-chip">{pending.match.matchFormat}</span>}
        </p>
        {pending.match.lobby ? <p className="mc-pend-lobby">{cardTitle(pending.match)}</p> : <Faceoff match={pending.match} calm={calm} names />}
        <Countdown match={pending.match} waiting={pending.state === 'waiting'} />
        <div className="mc-pend-actions">
          <a className="arena-outline" href={`#/arena/brackets?${new URLSearchParams({ bracket: pending.bracket.id })}`} onClick={() => setPending(null)}><GitBranch size={16} aria-hidden="true" />Bracket</a>
          <button type="button" className="arena-primary" onClick={() => setPending(null)}>Got it</button>
        </div>
      </div>}
    </Modal>
  </div>;
}

const teamCode = (team?: { collegeCode?: string; name?: string }) => team?.collegeCode || (team?.name || 'TBD').split(/\s+/)[0].slice(0, 6).toUpperCase();

/** Two crests, short codes and the score (or a big "vs"): the match at a glance, no sentence needed. */
function Faceoff({ match, calm, score = false, names = false }: { match: Match; calm: boolean; score?: boolean; names?: boolean }) {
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

/** The start time as one glass chip: "in 2 h", "Starting soon" once the time has passed, or the date. */
function When({ match, waiting }: { match: Match; waiting: boolean }) {
  const now = useNow(30_000);
  const at = startsAt(match);
  const text = (at === null && waiting) || (at !== null && at <= now) ? 'Starting soon' : at !== null && at - now < 86_400_000 ? `In ${Math.max(1, Math.round((at - now) / 3_600_000))} h` : whenLabel(match);
  return <span className="mc-glass-chip is-time"><CalendarDays size={14} aria-hidden="true" />{text}</span>;
}

/** A ticking countdown to the start; "Starting soon" once the time has passed. */
function Countdown({ match, waiting }: { match: Match; waiting: boolean }) {
  const now = useNow(1000);
  const at = startsAt(match);
  if (match.status === 'completed') return <p className="mc-count-line">Final <b>{match.score.team1Score}:{match.score.team2Score}</b></p>;
  if (at === null || at <= now) return <div className="mc-countdown is-soon"><span className="mc-pulse" aria-hidden="true" /><strong>{at === null && !waiting ? 'Time to be announced' : 'Any minute now'}</strong><small>It opens here the moment it goes live.</small></div>;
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
