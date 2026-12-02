import React, { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { BracketDraft } from '../../lib/types';
import { completedSeries } from '../../lib/standings';
import { bracketStandings, type StandingRow } from '../../lib/bracketStandings';
import { bracketScheduleLabel } from '../../lib/calendar';
import { publicationGameKey } from '../../lib/bracketPublication';
import { matchName } from '../../lib/matchName';
import { Modal } from '../ui/Modal';
import { sideOf, type CrestSide } from '../common/ScheduleCrest';
import { GAME_ARTWORK } from '../common/GameArtworkTiles';
import { PlayerRoster } from './PlayerRoster';
import { StandingsPodium } from '../three/StandingsPodium';
import { Search, ChevronRight, Crown, Radio } from 'lucide-react';
import { Trophy } from '../ui/Icons';
import { PlacementStandingsView } from './PlacementStandingsView';
import './StandingsDetails.css';
import './standingsPoster.css';

const STATE_LABEL: Record<StandingRow['state'], string> = { champion: 'Champion', live: 'Live', alive: 'Still in', out: 'Out' };
const STATE_TONE: Record<StandingRow['state'], string> = { champion: 'is-gold', live: 'is-live', alive: 'is-success', out: 'is-muted' };

function TeamCrest({ side, size = 'md' }: { side: CrestSide; size?: 'sm' | 'md' | 'lg' }) {
  return <span className={`stp-crest is-${size}`} style={{ '--crest': side.color } as CSSProperties} aria-hidden="true">
    {side.logo ? <img src={side.logo} alt="" loading="lazy" /> : <b>{side.monogram}</b>}
  </span>;
}

function statusText(row: StandingRow, elimination: boolean) {
  if (row.state === 'out') return row.reached ? `Out in ${row.reached}` : 'Out';
  if (row.state === 'champion') return 'Champion';
  if (row.state === 'live') return 'Playing now';
  return elimination ? 'Still in' : 'Playing';
}

/** Flashes for a few seconds after the bracket's results change while the page is open. */
function useJustUpdated(signature: string, holdMs = 5000) {
  const last = useRef(signature);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (last.current === signature) return;
    last.current = signature; setAt(Date.now());
    const timer = setTimeout(() => setAt(0), holdMs);
    return () => clearTimeout(timer);
  }, [signature, holdMs]);
  return at > 0;
}

/**
 * The team table for one published bracket. Every team in the bracket is listed, including teams that have not
 * played yet, and the order follows the bracket: champion, teams still in, then teams that are out by how far they got.
 */
export function StandingsView({ bracket }: { bracket?: BracketDraft }) {
  const reduce = useReducedMotion();
  const table = useMemo(() => bracketStandings(bracket?.status === 'published' ? bracket.matches : []), [bracket]);
  const isSwiss = table.format === 'swiss';
  const [search, setSearch] = useState(''), [selectedId, setSelectedId] = useState<string | null>(null), [detailTab, setDetailTab] = useState('matches');
  const selected = table.rows.find(row => row.team.id === selectedId);
  const needle = search.toLowerCase().trim();
  const filtered = table.rows.filter(row => `${row.team.name} ${row.team.collegeCode}`.toLowerCase().includes(needle));
  const history = selected && bracket ? completedSeries(bracket.matches).filter(entry => entry.team1.id === selected.team.id || entry.team2.id === selected.team.id) : [];

  if (!table.rows.length) return <section className="stp-table-wrap stp-empty"><Trophy size={26} aria-hidden="true" /><div><h2>No teams yet</h2><p>Teams appear here as soon as the bracket is published.</p></div></section>;

  return <section className="stp-table-wrap published-standings" aria-labelledby="stp-table-title">
    <div className="stp-table-head">
      <h2 id="stp-table-title">All {table.rows.length} teams</h2>
      <label className="stp-search"><Search size={16} aria-hidden="true" /><input aria-label="Find a team in standings" type="search" placeholder="Find a team" value={search} onChange={event => setSearch(event.target.value)} /></label>
    </div>
    <div className="stp-scroll">
      <table className="stp-table">
        <caption className="sr-only">Standings for {bracket?.title}</caption>
        <thead><tr>
          <th scope="col" className="stp-col-place">#</th>
          <th scope="col">Team</th>
          <th scope="col" className="stp-col-record">Series</th>
          <th scope="col" className="stp-col-games">Games</th>
          {isSwiss && <th scope="col" className="stp-col-games"><abbr title="Total wins of the teams this team played">Buchholz</abbr></th>}
          <th scope="col" className="stp-col-form">Form</th>
          <th scope="col" className="stp-col-next">Next</th>
        </tr></thead>
        <tbody>
          <AnimatePresence initial={false}>
            {filtered.map(row => {
              const side = sideOf(row.team, bracket);
              const opponent = row.next && sideOf(row.next.opponent, bracket);
              return <motion.tr key={row.team.id} layout={reduce ? false : 'position'} transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className={`stp-row ${STATE_TONE[row.state]}`}>
                <td className="stp-col-place"><span className="stp-place">{row.state === 'champion' ? <Crown size={20} aria-label="1" /> : row.place}</span></td>
                <th scope="row">
                  <button type="button" className="stp-team" aria-haspopup="dialog" onClick={() => { setSelectedId(row.team.id); setDetailTab('matches'); }}>
                    <TeamCrest side={side} />
                    <span className="stp-team-copy">
                      <strong>{row.team.name}</strong>
                      <span className={`stp-state ${STATE_TONE[row.state]}`}>{row.state === 'live' && <i aria-hidden="true" />}{statusText(row, table.elimination)}{row.placeLabel && row.state !== 'champion' ? ` · ${row.placeLabel}` : ''}</span>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </th>
                <td className="stp-col-record"><span className="stp-record"><b>{row.wins}</b><span>–</span><b>{row.losses}</b></span>{row.byes > 0 && <small className="stp-bye">+{row.byes} bye{row.byes === 1 ? '' : 's'}</small>}</td>
                <td className="stp-col-games">{row.gameWins}–{row.gameLosses}</td>
                {isSwiss && <td className="stp-col-games">{row.buchholz ?? 0}</td>}
                <td className="stp-col-form"><span className="stp-form" role="img" aria-label={row.form.length ? `Last results: ${row.form.map(r => r === 'W' ? 'won' : 'lost').join(', ')}` : 'No results yet'}>
                  {row.form.length ? row.form.map((result, i) => <i key={i} className={result === 'W' ? 'is-w' : 'is-l'} aria-hidden="true">{result}</i>) : <em>—</em>}
                </span></td>
                <td className="stp-col-next">{row.next ? <span className="stp-next">
                  {row.next.match.status === 'live' ? <span className="stp-live-tag"><Radio size={13} aria-hidden="true" />Live</span> : <small>{matchName(row.next.match)}</small>}
                  <span className="stp-vs">vs {opponent && opponent.known ? opponent.name : 'TBD'}</span>
                </span> : <em className="stp-muted">{row.state === 'out' ? 'Done' : '—'}</em>}</td>
              </motion.tr>;
            })}
          </AnimatePresence>
        </tbody>
      </table>
    </div>
    {!filtered.length && <p className="stp-muted" role="status">No teams match “{search}”.</p>}
    <p className="stp-note">{isSwiss ? 'Swiss: series wins (byes included), then Buchholz, then game difference.' : table.elimination ? 'Order follows the bracket. Series and games count played matches only; byes are shown apart.' : 'Series wins first, then game difference.'}</p>
    <Modal icon={<Trophy size={22} />} open={!!selected} onClose={() => setSelectedId(null)} title={selected?.team.name || 'Team results'} description={bracket?.title} className="standings-detail-dialog">
      {selected && <>
        <div className="standings-summary">
          <div><span>Place</span><strong>{selected.placeLabel || selected.place}</strong></div>
          <div><span>Series</span><strong>{selected.wins}–{selected.losses}</strong></div>
          <div><span>Games</span><strong>{selected.gameWins}–{selected.gameLosses}</strong></div>
        </div>
        <div className="broadcast-segments" role="group" aria-label="Team details">
          <button type="button" aria-pressed={detailTab === 'matches'} onClick={() => setDetailTab('matches')}>Matches</button>
          <button type="button" aria-pressed={detailTab === 'players'} onClick={() => setDetailTab('players')}>Players</button>
        </div>
        {detailTab === 'players' ? <PlayerRoster team={selected.team} /> : <div className="standings-match-history">
          {selected.next && <article><span className="series-result-next">Next</span><div><strong>vs {selected.next.opponent?.name || 'TBD'}</strong><small>{selected.next.match.roundName} · {bracketScheduleLabel(selected.next.match)}</small></div></article>}
          {selected.byes > 0 && <p className="studio-muted">{selected.byes} automatic bye win{selected.byes === 1 ? '' : 's'}. No games were played for a bye.</p>}
          {!history.length && !selected.next && <p className="studio-muted">No matches played yet.</p>}
          {[...history].reverse().map(({ match, winner, team1, team2 }) => <article key={match.id}>
            <span className={winner === selected.team.id ? 'series-result-won' : 'series-result-lost'}>{winner === selected.team.id ? 'Won' : 'Lost'}</span>
            <div><strong>vs {team1.id === selected.team.id ? team2.name : team1.name}</strong><small>{match.roundName} · {bracketScheduleLabel(match)}</small></div>
            <b>{team1.id === selected.team.id ? `${match.score.team1Score}–${match.score.team2Score}` : `${match.score.team2Score}–${match.score.team1Score}`}</b>
          </article>)}
        </div>}
      </>}
    </Modal>
  </section>;
}

/** A podium you can see without WebGL: three blocks with crests. */
function FlatPodium({ rows, bracket }: { rows: StandingRow[]; bracket: BracketDraft }) {
  const order = [rows[1], rows[0], rows[2]];
  return <div className="stp-flat">{order.map((row, i) => row && <div key={row.team.id} className={`stp-flat-step is-p${[2, 1, 3][i]}`}>
    <TeamCrest side={sideOf(row.team, bracket)} size="lg" />
    <div className="stp-flat-block"><b>{[2, 1, 3][i]}</b><span>{row.team.name}</span></div>
  </div>)}</div>;
}

function StandingsBoard({ bracket }: { bracket: BracketDraft }) {
  const table = useMemo(() => bracketStandings(bracket.matches), [bracket]);
  const updated = useJustUpdated(table.signature);
  const art = GAME_ARTWORK.find(item => `game-${item.id}` === publicationGameKey(bracket));
  const leader = table.rows[0];
  const stillIn = table.rows.filter(row => row.state !== 'out').length;
  const podiumKey = table.rows.slice(0, 3).map(row => `${row.team.id}:${row.wins}`).join('|') + (table.champion ? ':c' : '');
  const podium = table.rows.map(row => {
    const side = sideOf(row.team, bracket);
    return { id: row.team.id, name: row.team.name, monogram: side.monogram, color: side.color, logo: side.logo, wins: row.wins, out: row.state === 'out', live: row.state === 'live' };
  });
  const pct = table.total ? Math.round(table.played / table.total * 100) : 0;
  return <>
    <section className={`stp-hero${updated ? ' is-updated' : ''}`} aria-labelledby="stp-event">
      <StandingsPodium className="stp-stage" teams={podium} champion={!!table.champion} playKey={podiumKey} fallback={<FlatPodium rows={table.rows} bracket={bracket} />} />
      <div className="stp-board">
        <p className="stp-game">{art && <img src={art.image} alt="" />}{bracket.gameName}</p>
        <h2 id="stp-event">{bracket.title}</h2>
        <AnimatePresence>{updated && <motion.p key="updated" className="stp-updated" role="status" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>Updated just now</motion.p>}</AnimatePresence>
        {leader && <div className={`stp-leader ${table.champion ? 'is-gold' : 'is-brand'}`}>
          <TeamCrest side={sideOf(leader.team, bracket)} size="lg" />
          <div><span>{table.champion ? 'Champion' : table.played ? 'Leading' : 'Top seed'}</span><strong>{leader.team.name}</strong></div>
          {table.champion && <Crown size={26} aria-hidden="true" />}
        </div>}
        <dl className="stp-stats">
          <div><dt>Teams</dt><dd>{table.rows.length}</dd></div>
          <div><dt>{table.elimination ? 'Still in' : 'Playing'}</dt><dd>{stillIn}</dd></div>
          <div className={table.live ? 'is-live' : ''}><dt>Live</dt><dd>{table.live}</dd></div>
        </dl>
        <div className="stp-progress">
          <div className="stp-progress-top"><span>Matches played</span><b>{table.played}<small> / {table.total}</small></b></div>
          <span className="stp-bar" role="progressbar" aria-label="Matches played" aria-valuemin={0} aria-valuemax={table.total} aria-valuenow={table.played}><span style={{ width: `${pct}%` }} /></span>
        </div>
      </div>
    </section>
    <StandingsView bracket={bracket} />
  </>;
}

export function StandingsPage({ brackets, selectedId, onSelect }: { brackets: BracketDraft[]; selectedId?: string | null; onSelect: (id: string) => void }) {
  const bracket = brackets.find(item => item.id === selectedId) ?? brackets[0];

  return <div className="module-page adp stp">
    <header className="adp-head">
      <span className="adp-giant" aria-hidden="true">Standings</span>
      <div className="adp-title">
        <h1>Standings</h1>
        <p><span className="stp-live-dot" aria-hidden="true" />Straight from the bracket. Scores update here the moment they are saved.</p>
      </div>
    </header>
    {brackets.length > 1 && <div className="stp-games" role="group" aria-label="Published bracket">
      {brackets.map((item, index) => {
        const art = GAME_ARTWORK.find(game => `game-${game.id}` === publicationGameKey(item));
        const live = item.matches.some(match => match.status === 'live');
        return <button key={`${item.id}-${index}`} type="button" className="stp-game-tab" aria-pressed={item.id === bracket?.id} onClick={() => onSelect(item.id)} title={item.title}>
          {art && <img src={art.image} alt="" />}
          <span><strong>{art?.name || item.gameName}</strong><small>{item.title}</small></span>
          {live && <span className="stp-tab-live">Live</span>}
        </button>;
      })}
    </div>}
    {!bracket ? <section className="stp-table-wrap stp-empty"><Trophy size={26} aria-hidden="true" /><div><h2>No published bracket yet</h2><p>Standings appear once organizers publish a bracket.</p></div></section>
      : bracket.placement ? <PlacementStandingsView key={bracket.id} event={bracket.placement} />
      : <StandingsBoard key={bracket.id} bracket={bracket} />}
  </div>;
}
