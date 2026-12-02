import React, { useMemo, useState, type CSSProperties } from 'react';
import type { BracketDraft } from '../../lib/types';
import { publicationGameKey } from '../../lib/bracketPublication';
import { bracketStandings } from '../../lib/bracketStandings';
import { CHAMPION_THEMES, championGame } from '../../lib/champion';
import { GAME_ARTWORK } from '../common/GameArtworkTiles';
import { sideOf } from '../common/ScheduleCrest';
import { StudioPreview } from '../three/StudioPreview';
import { ArrowRight, GitBranch, Plus, Radio } from '../ui/Icons';
import { Crown } from 'lucide-react';
import './bracketsPoster.css';

/**
 * Viewer Brackets home in the poster language: a 3D bracket of the game you point at (the light runs the winner's
 * path to the trophy), game picture chips, and one poster card per published bracket with its progress, live
 * matches and champion.
 */
export function ChooseTournamentView({ brackets, onSelectBracket, onCreateBracket }: {
  brackets: BracketDraft[];
  onSelectBracket: (bracket: BracketDraft) => void;
  onCreateBracket?: () => void;
}) {
  const [game, setGame] = useState('all');
  const visible = brackets.filter(bracket => game === 'all' || publicationGameKey(bracket) === `game-${game}`);
  const [focusId, setFocusId] = useState<string | null>(null);
  const focus = visible.find(bracket => bracket.id === focusId) ?? visible[0];
  const tables = useMemo(() => new Map(brackets.map(bracket => [bracket.id, bracketStandings(bracket.matches)])), [brackets]);
  const theme = CHAMPION_THEMES[focus ? championGame(focus) : 'other'];
  const liveTotal = brackets.reduce((sum, bracket) => sum + (tables.get(bracket.id)?.live || 0), 0);

  return <div className="module-page adp brk">
    <header className="adp-head">
      <span className="adp-giant" aria-hidden="true">Brackets</span>
      <div className="adp-title">
        <h1>Brackets</h1>
        <p>{brackets.length} published{liveTotal ? ` · ${liveTotal} live now` : ''}. Pick one to see every match and score.</p>
      </div>
      {onCreateBracket && <div className="adp-head-actions">
        <button type="button" className="arena-primary" onClick={onCreateBracket}><Plus size={16} aria-hidden="true" /> Create bracket</button>
      </div>}
    </header>

    <div className="ah-chips brk-chips" role="group" aria-label="Filter brackets by game">
      <button type="button" className="ah-chip" aria-pressed={game === 'all'} onClick={() => setGame('all')}>All games <span className="ah-chip-count">{brackets.length}</span></button>
      {GAME_ARTWORK.map(item => {
        const count = brackets.filter(bracket => publicationGameKey(bracket) === `game-${item.id}`).length;
        return <button key={item.id} type="button" className="ah-chip" aria-pressed={game === item.id} onClick={() => setGame(item.id)}>
          <img className="ah-chip-img" src={item.image} alt="" />{item.name}<span className="ah-chip-count">{count}</span>
        </button>;
      })}
    </div>

    {visible.length ? <>
      {focus && <section className="brk-hero" style={{ '--a': theme.primary, '--b': theme.secondary } as CSSProperties} aria-label="Bracket preview">
        {theme.art && <img key={`art-${focus.id}`} className="brk-hero-art" src={theme.art} alt="" />}
        <StudioPreview kind="bracket" teams={Math.max(4, tables.get(focus.id)?.rows.length || focus.teamsCount || 8)} primary={theme.primary} secondary={theme.secondary}
          playKey={focus.id} className="brk-hero-3d" />
        <div className="brk-hero-copy" key={`copy-${focus.id}`}>
          <small>{focus.gameName}</small>
          <strong>{focus.title}</strong>
          <button type="button" className="arena-primary" onClick={() => onSelectBracket(focus)}>Open bracket <ArrowRight size={16} aria-hidden="true" /></button>
        </div>
      </section>}

      <div className="brk-grid viewer-bracket-grid">
        {visible.map((bracket, index) => {
          const artwork = GAME_ARTWORK.find(item => `game-${item.id}` === publicationGameKey(bracket));
          const table = tables.get(bracket.id)!;
          const pct = table.total ? Math.round(table.played / table.total * 100) : 0;
          const crests = table.rows.slice(0, 6);
          return <button type="button" key={`${bracket.id}-${index}`} className={`stream-game-card brk-card${focus?.id === bracket.id ? ' is-focus' : ''}`}
            onClick={() => onSelectBracket(bracket)} onMouseEnter={() => setFocusId(bracket.id)} onFocus={() => setFocusId(bracket.id)}>
            <span className="brk-card-art">
              {artwork && <img src={artwork.image} alt="" />}
              {table.live > 0 && <span className="brk-live"><Radio size={13} aria-hidden="true" />{table.live} live</span>}
            </span>
            <span className="brk-card-body">
              <span className="brk-card-game">{bracket.gameName}</span>
              <strong className="brk-card-title">{bracket.title}</strong>
              {table.champion
                ? <span className="brk-card-champ"><Crown size={16} aria-hidden="true" />{table.champion.name}</span>
                : <span className="brk-crests" aria-hidden="true">
                  {crests.map(row => { const side = sideOf(row.team, bracket); return <span key={row.team.id} className="brk-crest" style={{ '--crest': side.color } as CSSProperties}>{side.logo ? <img src={side.logo} alt="" /> : <b>{side.monogram}</b>}</span>; })}
                  {table.rows.length > crests.length && <span className="brk-crest is-more"><b>+{table.rows.length - crests.length}</b></span>}
                </span>}
              <span className="brk-meter">
                <span className="brk-meter-top"><span><GitBranch size={14} aria-hidden="true" />{table.rows.length || bracket.teamsCount} teams</span><b>{table.played}/{table.total} played</b></span>
                <span className="brk-bar"><span style={{ width: `${pct}%` }} /></span>
              </span>
              <span className="brk-go">View bracket <ArrowRight size={16} aria-hidden="true" /></span>
            </span>
          </button>;
        })}
      </div>
    </> : <div className="ah-empty-panel"><GitBranch size={22} aria-hidden="true" /><strong>No bracket for this game yet</strong><p>Organizers publish brackets here once teams are confirmed.</p>{game !== 'all' && <button type="button" className="arena-outline" onClick={() => setGame('all')}>Show all games</button>}</div>}
  </div>;
}
