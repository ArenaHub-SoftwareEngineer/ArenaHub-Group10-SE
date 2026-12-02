import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { BracketDraft, Match } from '../../lib/types';
import { bracketScheduleLabel, manilaToday, scheduleDate, timeOrder } from '../../lib/calendar';
import { scheduleTimeLabel } from '../../lib/matchTiming';
import { upcomingOrder, watchGames, type WatchCard } from '../../lib/watchCards';
import { isWatchableLiveMatch, matchThumbnails, preferredMatchBroadcast } from '../../lib/streamUtils';
import { MultiMatchViewer } from './MultiMatchViewer';
import { WatchCardView, cardTitle } from './WatchCardView';
import { BroadcastIllustration, CalendarIllustration } from '../ui/Illustrations';
import { LayoutGrid } from 'lucide-react';
import { CalendarDays, ChevronLeft, ChevronRight, Eye, GitBranch, Play, Radio } from '../ui/Icons';
import { Countdown, Faceoff, GAME_SHORT, whenLabel } from '../common/MatchPoster';
import { startsAt } from '../../lib/adminInsights';
import { useNow } from '../admin/SystemLog';
import { Modal } from '../ui/Modal';
import { formatViewers, useViewerCounts } from '../../lib/presence';
import { useCalm } from '../../lib/useCalm';
import './matchCenter.css';

export { whenLabel };

type Filter = 'all' | 'live' | 'upcoming' | string;
const ADVANCE_MS = 8000;
const EASE = [0.16, 1, 0.3, 1] as const;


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

    {filter === 'all' && card && <div className="mc-feature"
      onMouseEnter={() => { held.current = true; }} onMouseLeave={() => { held.current = false; }}
      onFocus={() => { held.current = true; }} onBlur={() => { held.current = false; }}
      onKeyDown={event => { if (event.key === 'ArrowRight') { event.preventDefault(); go(1); } if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1); } }}>
      <section className={`mc-stage${card.state === 'live' ? ' is-live' : ''}`} aria-roledescription="carousel" aria-label="Featured matches">
        <StageMedia key={card.match.id} card={card} calm={calm} />
        <span className="mc-stage-shade" aria-hidden="true" />
        <motion.div key={`info-${card.match.id}`} className="mc-stage-info" aria-live="polite" initial={calm ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE }}>
          <p className="mc-chips-row">
            {card.state === 'live' ? <span className="mc-badge-live"><i />Live</span> : <When match={card.match} waiting={card.state === 'waiting'} />}
            <span className="mc-glass-chip">{GAME_SHORT[card.gameId] || `${card.gameLabel}${card.mode ? ` ${card.mode === 'Battle Royale' ? 'BR' : 'MP'}` : ''}`}</span>
            <span className="mc-glass-chip">{card.match.roundName}</span>
            {card.state === 'live' && (viewerCounts[card.match.id] ?? 0) > 0 && <span className="mc-glass-chip"><Eye size={14} aria-hidden="true" />{formatViewers(viewerCounts[card.match.id])}</span>}
          </p>
          <h2 className={card.match.lobby ? 'mc-stage-title' : 'sr-only'}>{cardTitle(card.match)}</h2>
          {!card.match.lobby && <Faceoff match={card.match} calm={calm} score={card.state === 'live' || card.state === 'waiting'} />}
          <div className="mc-actions">
            <button type="button" className="arena-primary" onClick={() => open(card)}><Play size={16} aria-hidden="true" />{card.state === 'live' ? 'Watch now' : 'Details'}</button>
            {count > 1 && <span className="mc-stage-arrows">
              <button type="button" className="mc-arrow" aria-label="Previous match" onClick={() => go(-1)}><ChevronLeft size={20} /></button>
              <button type="button" className="mc-arrow" aria-label="Next match" onClick={() => go(1)}><ChevronRight size={20} /></button>
            </span>}
          </div>
        </motion.div>
      </section>
      {count > 1 && <div className="mc-strip" role="tablist" aria-label="Choose a featured match">{featured.map((item, i) =>
        <button key={item.match.id} type="button" role="tab" aria-selected={i === active} className={`mc-tile${item.state === 'live' ? ' is-live' : ''}`}
          onClick={() => i === active ? open(item) : setActive(i)}>
          <span className="mc-tile-art"><TileArt card={item} />
            <span className="mc-tile-state">{item.state === 'live' ? 'Live' : item.state === 'waiting' ? 'Soon' : whenLabel(item.match)}</span>
          </span>
          <span className="mc-tile-text"><strong>{cardTitle(item.match)}</strong><small>{GAME_SHORT[item.gameId] || item.gameLabel} · {item.match.roundName}</small></span>
        </button>)}</div>}
    </div>}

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



/** The start time as one glass chip: "in 2 h", "Starting soon" once the time has passed, or the date. */
function When({ match, waiting }: { match: Match; waiting: boolean }) {
  const now = useNow(30_000);
  const at = startsAt(match);
  const text = (at === null && waiting) || (at !== null && at <= now) ? 'Starting soon' : at !== null && at - now < 86_400_000 ? `In ${Math.max(1, Math.round((at - now) / 3_600_000))} h` : whenLabel(match);
  return <span className="mc-glass-chip is-time"><CalendarDays size={14} aria-hidden="true" />{text}</span>;
}


/** Best still picture for a match: the organizer's thumbnail or stream frame, then the game art. */
function useStill(card: WatchCard) {
  const sources = useMemo(() => matchThumbnails(card.match, card.image), [card.match, card.image]);
  const [index, setIndex] = useState(0);
  const src = sources[index];
  // YouTube answers a missing frame with a 120 x 90 grey picture instead of an error: treat that as missing.
  const onLoad = (event: React.SyntheticEvent<HTMLImageElement>) => { if (src !== card.image && event.currentTarget.naturalWidth <= 120) setIndex(i => i + 1); };
  return { src, onError: () => setIndex(i => i + 1), onLoad };
}

/**
 * The stage picture. A live match with a player shows the broadcast itself, muted and edge to edge, once the still has
 * had a moment to load; everything else shows its best still. Clicks go to the info layer, never into the player.
 */
function StageMedia({ card, calm }: { card: WatchCard; calm: boolean }) {
  const still = useStill(card);
  const embed = card.state === 'live' ? preferredMatchBroadcast(card.match)?.embedUrl ?? null : null;
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!embed || calm) return;
    const id = window.setTimeout(() => setPlaying(true), 600);
    return () => window.clearTimeout(id);
  }, [embed, calm]);
  return <div className="mc-stage-media" aria-hidden="true">
    {still.src ? <img src={still.src} alt="" decoding="async" onError={still.onError} onLoad={still.onLoad} className={still.src === card.image ? 'is-artwork' : undefined} />
      : <span className="mc-stage-blank" />}
    {embed && playing && <iframe src={embed} title="Live preview" tabIndex={-1} allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" />}
  </div>;
}

function TileArt({ card }: { card: WatchCard }) {
  const still = useStill(card);
  return still.src ? <img src={still.src} alt="" loading="lazy" decoding="async" onError={still.onError} onLoad={still.onLoad} /> : <span className="mc-stage-blank" />;
}
