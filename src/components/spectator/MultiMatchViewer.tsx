import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import type { Match } from '../../lib/types';
import { isWatchableLiveMatch } from '../../lib/streamUtils';
import { BroadcastPlayer } from '../common/BroadcastPlayer';
import { Modal } from '../ui/Modal';
import { LayoutGrid } from 'lucide-react';
import { ArrowUpRight, Check, Play, Volume2 } from '../ui/Icons';
import { useCalm } from '../../lib/useCalm';
import '../common/Broadcasting.css';
import './multiView.css';

export interface LiveEntry { match: Match; gameName: string; bracketTitle: string; gameId: string; image?: string }
const MAX = 4;
const EASE = [0.16, 1, 0.3, 1] as const;
const title = (match: Match) => `${match.team1?.name || 'TBD'} vs ${match.team2?.name || 'TBD'}`;

/**
 * Multi-view: watch two to four live matches side by side (say MLBB and Dota 2 at the same time).
 * Step 1 picks the matches on poster cards, with a live preview of the screen layout; step 2 plays them in a grid.
 * Players load only in step 2, so picking costs no data.
 */
export function MultiMatchViewer({ open, onClose, entries, onSelectMatch }: {
  open: boolean; onClose: () => void; entries: LiveEntry[]; onSelectMatch: (match: Match, game: string) => void;
}) {
  const calm = useCalm();
  const available = entries.filter(entry => isWatchableLiveMatch(entry.match));
  const [ids, setIds] = useState<string[]>([]);
  const [watching, setWatching] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) { setIds(available.slice(0, Math.min(MAX, available.length)).map(entry => entry.match.id)); setWatching(false); } }, [open]);
  const selected = ids.map(id => available.find(entry => entry.match.id === id)).filter(Boolean) as LiveEntry[];
  const toggle = (id: string) => setIds(current => current.includes(id) ? current.filter(item => item !== id) : current.length >= MAX ? current : [...current, id]);

  return <Modal open={open} onClose={onClose} title="Multi-view" className={`mv-dialog${watching ? ' is-watching' : ''}`}
    description={watching ? `${selected.length} live ${selected.length === 1 ? 'match' : 'matches'} side by side` : 'Watch up to four live matches side by side.'}>
    {watching ? <div className="mv-watch">
      <div className="mv-toolbar">
        <p><Volume2 size={16} aria-hidden="true" />Turn on sound in one player at a time, so the commentary does not overlap.</p>
        <button type="button" className="arena-outline" onClick={() => setWatching(false)}><LayoutGrid size={16} aria-hidden="true" />Change matches</button>
      </div>
      {selected.length ? <div className={`mv-grid is-${selected.length}`}>
        {selected.map(({ match, gameName, gameId }, i) => <motion.article key={match.id} className="mv-tile"
          initial={calm ? false : { opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.08, duration: 0.5, ease: EASE }}>
          <header>
            <span className="mv-slot">{i + 1}</span>
            <span className="mv-tile-text"><strong>{title(match)}</strong><small>{gameName} · {match.roundName} · {match.score.team1Score}–{match.score.team2Score}</small></span>
            <button type="button" className="mv-full" onClick={() => { onClose(); onSelectMatch(match, gameId); }}>Full match<ArrowUpRight size={14} aria-hidden="true" /></button>
          </header>
          <BroadcastPlayer match={match} compact />
        </motion.article>)}
      </div> : <p className="mv-empty">These matches are no longer live. Choose others to keep watching.</p>}
      {selected.length < ids.length && <p className="mv-note" role="status">A picked match ended or lost its broadcast link.</p>}
    </div> : <div className="mv-pick">
      <div className="mv-layout" aria-hidden="true">
        <div className={`mv-layout-screen is-${Math.max(1, selected.length)}`}>
          {Array.from({ length: Math.max(1, selected.length) }, (_, i) => <motion.span key={selected[i]?.match.id ?? i} layout={!calm} className={selected[i] ? 'is-on' : ''}
            transition={{ type: 'spring', stiffness: 260, damping: 26 }}>
            {selected[i]?.image && <img src={selected[i].image} alt="" />}<b>{i + 1}</b>
          </motion.span>)}
        </div>
        <p><strong>{selected.length} of {MAX}</strong> screens</p>
      </div>
      <div className="mv-cards" role="group" aria-label="Choose live matches">
        {available.map(({ match, gameName, bracketTitle, image }, i) => {
          const slot = ids.indexOf(match.id);
          const on = slot >= 0;
          return <motion.button key={match.id} type="button" className={`mv-card${on ? ' is-on' : ''}`} aria-pressed={on} disabled={!on && ids.length >= MAX}
            onClick={() => toggle(match.id)} initial={calm ? false : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05, duration: 0.45, ease: EASE }}>
            {image && <img className="mv-card-art" src={image} alt="" />}
            <span className="mv-card-top"><span className="mv-live"><i />Live</span><span className="mv-check" aria-hidden="true">{on ? <><Check size={14} />{slot + 1}</> : null}</span></span>
            <span className="mv-card-text"><small>{gameName}</small><strong>{title(match)}</strong><span>{match.score.team1Score}–{match.score.team2Score} · {match.roundName}</span></span>
            <span className="sr-only">{bracketTitle}</span>
          </motion.button>;
        })}
      </div>
      {available.length < 2 && <p className="mv-empty">{available.length ? 'Only one match is live right now. Multi-view needs at least two.' : 'No live broadcasts right now.'}</p>}
      <footer className="mv-foot">
        <span aria-live="polite">{selected.length < 2 ? 'Pick at least 2 matches' : `${selected.length} matches picked`}</span>
        <button type="button" className="arena-primary" disabled={selected.length < 2} onClick={() => setWatching(true)}><Play size={16} aria-hidden="true" />Watch {selected.length >= 2 ? `${selected.length} matches` : 'together'}</button>
      </footer>
    </div>}
  </Modal>;
}
