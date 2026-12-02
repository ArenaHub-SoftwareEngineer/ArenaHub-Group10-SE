// Bracket Studio home, in the order the work happens:
//   1 New        -> pick the game: MLBB, Dota 2, CODM Multiplayer (brackets) or CODM Battle Royale (a lobby).
//                   A 3D preview of what you are about to make fills the space beside the cards.
//   2 Drafts     -> saved work that spectators cannot see yet, newest first, with when it was saved.
//                   A bracket replaced by a newer publish lands here as "Was live"; publishing it swaps back
//                   its teams, results and schedule in one step.
//   3 Published  -> what spectators see. Pick one to update results; a finished one plays the champion moment.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BracketDraft, Match } from '../../../lib/types';
import { seriesWinsNeeded } from '../../../lib/types';
import { firestoreService } from '../../../lib/firestore';
import { publicationGameKey } from '../../../lib/bracketPublication';
import { FAIR_PLAY_GAMES } from '../../../lib/fairPlayGames';
import { matchName } from '../../../lib/matchName';
import { bracketProgress, canScoreMatch, winnerScores } from '../../../lib/liveResults';
import { championOf, championSeenKey, CHAMPION_THEMES, championGame, type ChampionGame } from '../../../lib/champion';
import { StudioPreview } from '../../three/StudioPreview';
import { errorMessage } from '../../../lib/errors';
import { TournamentBracketCanvas } from '../../spectator/TournamentBracketCanvas';
import { PlacementStandingsView } from '../../spectator/PlacementStandingsView';
import { BracketTeamBadge } from '../../common/BracketTeamBadge';
import { ChampionCelebration } from '../../common/ChampionCelebration';
import { BrCreateForm, BrResults } from './BrEvent';
import { canEditMatchSchedule, missingMatchSchedules } from '../../../lib/streamSchedule';
import { clockLabel } from '../../../lib/matchTiming';
import { TimeField } from '../../ui/TimeField';
import { Req } from '../../ui/Req';
import { useToast } from '../../ui/Toast';
import { ArrowRight, Calendar, Check, Clock, Edit2, ExternalLink, GitBranch, LoaderCircle, Minus, Plus, RotateCcw, Trash2, Trophy } from '../../ui/Icons';
import '../adminPoster.css';
import './liveBoard.css';
import './studioHome.css';

type Tab = 'new' | 'drafts' | 'published';
type Filter = 'todo' | 'live' | 'played';

const art = (bracket: BracketDraft) => FAIR_PLAY_GAMES.find(game => `game-${game.id}` === publicationGameKey(bracket))?.image
  ?? (bracket.placement ? '/fairplay-codm.webp' : undefined);
/** "CODM · Battle Royale" and "CODM · Multiplayer" stay apart on every card. */
export const gameLabel = (bracket: BracketDraft) => {
  const key = bracket.placement ? 'game-codm-br' : publicationGameKey(bracket);
  const game = FAIR_PLAY_GAMES.find(entry => `game-${entry.id}` === key);
  return game ? (game.id.startsWith('codm') ? `${game.name} · ${game.mode}` : game.name) : bracket.gameName || 'Custom game';
};
const kind = (bracket: BracketDraft) => bracket.placement ? 'Battle Royale lobby' : `${bracket.format || 'Bracket'} · ${bracket.teamsCount} teams`;
const byeMatch = (match: Match) => match.inactive || [match.team1, match.team2].some(team => team?.isBye || team?.name === 'BYE');
const STATUS: Record<Match['status'], [string, string]> = {
  upcoming: ['Not played', 'is-neutral'], 'pre-match': ['Check-in', 'is-info'], live: ['Live', 'is-live'], completed: ['Played', 'is-success'], alert: ['On hold', 'is-warning'],
};
const statusOf = (match: Match) => STATUS[match.status] ?? ['Not played', 'is-neutral'];

/** Card counts for brackets and Battle Royale lobbies alike. */
function progressOf(bracket: BracketDraft): { total: number; played: number; live: number; champion?: string } {
  const champion = championOf(bracket)?.name;
  if (!bracket.placement) { const p = bracketProgress(bracket); return { total: p.total, played: p.played, live: p.live, champion }; }
  const games = bracket.placement.games;
  return { total: games.length, played: games.filter(g => g.status === 'completed').length, live: games.filter(g => g.status === 'live').length, champion };
}

/** What New offers. Each bracket game starts its own bracket; Battle Royale is a lobby, not a bracket. */
type MakeId = Exclude<ChampionGame, 'other'>;
export interface NewGame { gameName: string; gameId: string }
const MAKE: { id: MakeId; name: string; short: string; line: string; art: string; game?: NewGame }[] = [
  { id: 'mlbb', name: 'Mobile Legends', short: 'MLBB', line: '5v5 bracket. Winners move on.', art: '/fairplay-mlbb.webp', game: { gameName: 'Mobile Legends: Bang Bang', gameId: 'game-mlbb' } },
  { id: 'dota2', name: 'Dota 2', short: 'Dota 2', line: '5v5 bracket. Winners move on.', art: '/fairplay-dota2.jpg', game: { gameName: 'Dota 2', gameId: 'game-dota2' } },
  { id: 'codm-mp', name: 'CODM Multiplayer', short: 'CODM MP', line: '5v5 bracket. Winners move on.', art: '/fairplay-codm.webp', game: { gameName: 'Call of Duty: Mobile Multiplayer', gameId: 'game-codm-mp' } },
  { id: 'codm-br', name: 'CODM Battle Royale', short: 'CODM BR', line: 'One lobby. Points for placing and kills.', art: '/fairplay-codm.webp' },
];

/** "Saved 2 h ago" plus the exact date and time, for draft cards. */
export function savedWhen(draft: Pick<BracketDraft, 'savedAt' | 'createdAt'>, now = Date.now()) {
  if (!draft.savedAt) return { ago: draft.createdAt && draft.createdAt !== 'Just now' ? `Made ${draft.createdAt}` : 'Saved earlier', exact: '' };
  const minutes = Math.max(0, Math.round((now - draft.savedAt) / 60000));
  const ago = minutes < 1 ? 'Saved just now' : minutes < 60 ? `Saved ${minutes} min ago` : minutes < 60 * 24 ? `Saved ${Math.round(minutes / 60)} h ago`
    : minutes < 60 * 24 * 7 ? `Saved ${Math.round(minutes / 1440)} d ago` : 'Saved';
  const exact = new Date(draft.savedAt).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  return { ago, exact };
}

export interface LiveBoardProps {
  live: BracketDraft[];
  drafts: BracketDraft[];
  working: BracketDraft | null;
  initialTab?: Tab;
  onNew: (game?: NewGame) => void;
  onContinue: () => void;
  onEdit: (bracket: BracketDraft) => void;
  onRemove: (bracket: BracketDraft) => void;
  onDeleteDraft: (draft: BracketDraft) => void;
}

export function LiveBoard({ live, drafts, working, initialTab, onNew, onContinue, onEdit, onRemove, onDeleteDraft }: LiveBoardProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<Tab>(initialTab ?? (live.length ? 'published' : drafts.length ? 'drafts' : 'new'));
  const [bracketId, setBracketId] = useState<string | null>(live[0]?.id ?? null);
  const bracket = live.find(entry => entry.id === bracketId) ?? live[0] ?? null;
  const [filter, setFilter] = useState<Filter>('todo');
  const [matchId, setMatchId] = useState<string | null>(null);
  // New tab: null = choose what to make; 'br' = the Battle Royale form (optionally continuing a saved BR draft).
  const [creating, setCreating] = useState<null | 'br'>(null);
  const [brDraft, setBrDraft] = useState<BracketDraft | null>(null);
  const [celebrating, setCelebrating] = useState<string | null>(null);
  const champion = useMemo(() => {
    const target = live.find(entry => entry.id === celebrating);
    return target ? championOf(target) : null;
  }, [live, celebrating]);
  const liveBr = live.find(entry => entry.placement);

  const real = useMemo(() => (bracket?.matches ?? []).filter(match => !byeMatch(match)), [bracket]);
  const lists: Record<Filter, Match[]> = useMemo(() => ({
    todo: real.filter(match => match.status !== 'completed' && canScoreMatch(match)),
    live: real.filter(match => match.status === 'live'),
    played: real.filter(match => match.status === 'completed'),
  }), [real]);
  const match = real.find(entry => entry.id === matchId) ?? null;
  // The same bracket spectators see (team names, scores, winners), one column per round.
  const rounds = useMemo(() => {
    const list: Match[][] = [];
    const all = bracket?.matches ?? [];
    const last = Math.max(1, ...all.map(entry => entry.round));
    for (let round = 1; round <= last; round++) list.push(all.filter(entry => entry.round === round));
    return list;
  }, [bracket]);
  const scorable = useMemo(() => new Set(real.map(entry => entry.id)), [real]);

  // A new bracket opens on its live match, or the first one still to play.
  useEffect(() => {
    if (!bracket) return;
    if (matchId && bracket.matches.some(entry => entry.id === matchId)) return;
    const first = lists.live[0] ?? lists.todo[0] ?? null;
    setMatchId(first?.id ?? null);
    setFilter(lists.live.length ? 'live' : 'todo');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bracket?.id]);

  // A result that crowns a champion plays the moment once, right away. Already-finished events do not autoplay.
  const crowned = useRef(new Set(live.filter(entry => championOf(entry)).map(entry => entry.id)));
  const afterSave = (saved: BracketDraft) => {
    const won = championOf(saved);
    if (!won || crowned.current.has(saved.id)) return;
    crowned.current.add(saved.id);
    try { localStorage.setItem(championSeenKey(won), '1'); } catch { /* the Champion button still replays it */ }
    setCelebrating(saved.id);
  };

  const pick = (id: string) => {
    const target = real.find(entry => entry.id === id);
    if (!target) return;
    setMatchId(id);
    setFilter(target.status === 'completed' ? 'played' : target.status === 'live' ? 'live' : 'todo');
  };
  // New and Drafts: the card under the pointer (or focus) drives the 3D preview.
  const [focusMake, setFocusMake] = useState<MakeId>('mlbb');
  const [focusDraft, setFocusDraft] = useState<string | null>(null);
  const shownDraft = drafts.find(draft => draft.id === focusDraft) ?? drafts[0];
  const liveFor = (id: MakeId) => live.filter(entry => championGame(entry) === id);
  const openTab = (next: Tab) => { setTab(next); if (next !== 'new') { setCreating(null); setBrDraft(null); } };
  const bracketChampion = bracket ? championOf(bracket) : null;

  return <div className="adp lbd">
    <header className="adp-head">
      <span className="adp-giant" aria-hidden="true">Brackets</span>
      <div className="adp-title">
        <h1><span className="adp-count">{live.length}</span> Published <span className="is-thin">{live.length === 1 ? 'bracket' : 'brackets'}</span></h1>
        <p>Make it, save a draft, publish, then update scores here.</p>
      </div>
    </header>

    {working && <button type="button" className="lbd-continue" onClick={onContinue}>
      <Edit2 size={16} aria-hidden="true" />
      <span><strong>Continue editing</strong><small>{working.title}</small></span>
      <span className="adp-pill is-warning">{working.status === 'published' ? 'Live copy' : 'Not live yet'}</span>
    </button>}

    <div className="ah-tabs lbd-tabs" role="tablist" aria-label="Bracket steps">
      {([['new', '1', 'New', null], ['drafts', '2', 'Drafts', drafts.length], ['published', '3', 'Published', live.length]] as const).map(([id, step, label, count]) =>
        <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => openTab(id)}>
          <span className="lbd-step" aria-hidden="true">{step}</span>{label}{count !== null && <span className="ah-chip-count">{count}</span>}
        </button>)}
    </div>

    {tab === 'new' && <div role="tabpanel" aria-label="New" className="lbd-new">
      {creating === 'br' ? <BrCreateForm key={brDraft?.id ?? 'fresh'} initial={brDraft} replacing={liveBr}
        onCancel={() => { setCreating(null); setBrDraft(null); }}
        onSaved={saved => { setCreating(null); setBrDraft(null); setTab('drafts'); showToast(`"${saved.title}" saved to Drafts.`, 'success'); }}
        onPublished={published => {
          setCreating(null); setBrDraft(null); setTab('published'); setBracketId(published.id);
          if (drafts.some(draft => draft.id === published.id)) void firestoreService.deleteSavedBracketDraft(published.id).catch(() => undefined);
          showToast('Battle Royale event published. Enter results as each game ends.', 'success');
        }} />
      : <div className="lbd-split">
        <StagePanel make={MAKE.find(entry => entry.id === focusMake)!} teams={focusMake === 'codm-br' ? 14 : 8} />
        <div className="lbd-makes" role="group" aria-label="Pick the game">
          {MAKE.map((entry, index) => {
            const running = liveFor(entry.id);
            return <button key={entry.id} type="button" className={`lbd-make${focusMake === entry.id ? ' is-focus' : ''}`} style={{ '--i': index } as React.CSSProperties}
              onPointerEnter={() => setFocusMake(entry.id)} onFocus={() => setFocusMake(entry.id)}
              onClick={() => entry.game ? onNew(entry.game) : setCreating('br')}>
              <img src={entry.art} alt="" />
              <span className="lbd-make-text">
                <strong>{entry.name}</strong>
                <small>{entry.line}</small>
                {running.length > 0 && <span className="lbd-make-live">{running.length} published</span>}
              </span>
              <span className="lbd-make-kind">{entry.game ? 'Bracket' : 'Lobby'}</span>
              <ArrowRight size={18} className="lbd-make-go" aria-hidden="true" />
            </button>;
          })}
        </div>
      </div>}
    </div>}

    {tab === 'drafts' && <div role="tabpanel" aria-label="Drafts" className="lbd-shelf">
      {!drafts.length ? <div className="adp-empty lbd-empty">
        <p>No drafts. Start one from New.</p>
        <button type="button" className="arena-outline" onClick={() => openTab('new')}><Plus size={16} aria-hidden="true" /> New</button>
      </div> : <div className="lbd-split">
        {shownDraft && <StagePanel draft={shownDraft} make={MAKE.find(entry => entry.id === (shownDraft.placement ? 'codm-br' : championGame(shownDraft)))}
          teams={shownDraft.placement ? shownDraft.placement.teams.length : shownDraft.teamsCount} />}
        <ul className="lbd-drafts" aria-label="Drafts">
          {drafts.map((draft, index) => {
            const when = savedWhen(draft);
            const image = art(draft);
            const open = () => { if (draft.placement) { setBrDraft(draft); setCreating('br'); setTab('new'); } else onEdit(draft); };
            return <li key={draft.id} className={`lbd-draft${shownDraft?.id === draft.id ? ' is-focus' : ''}`} style={{ '--i': index } as React.CSSProperties}
              onPointerEnter={() => setFocusDraft(draft.id)} onFocusCapture={() => setFocusDraft(draft.id)}>
              <button type="button" className="lbd-draft-open" onClick={open} aria-label={`Open draft ${draft.title}`}>
                {image ? <img src={image} alt="" /> : <span className="lbd-card-blank"><GitBranch size={20} /></span>}
                <span className="lbd-draft-text">
                  <strong>{draft.title}</strong>
                  <DraftChips draft={draft} />
                  <small>{draft.placement ? 'CODM Battle Royale' : draft.gameName && draft.gameName !== 'Esports Tournament' ? gameLabel(draft) : 'Game not picked yet'} · {draft.placement ? `${draft.placement.teams.length} squads` : `${draft.teamsCount} teams`}</small>
                </span>
                <span className="lbd-draft-time" title={when.exact || undefined}>
                  <Clock size={13} aria-hidden="true" />
                  <span><b>{when.ago}</b>{when.exact && <small>{when.exact}</small>}</span>
                </span>
              </button>
              <button type="button" className="quiet-icon-button lbd-draft-delete studio-delete-draft" aria-label={`Delete draft ${draft.title}`} title="Delete draft" onClick={() => onDeleteDraft(draft)}>
                <Trash2 size={16} />
              </button>
            </li>;
          })}
        </ul>
      </div>}
    </div>}

    {tab === 'published' && <div role="tabpanel" aria-label="Published" className="lbd-live">
      {!live.length && <div className="adp-empty lbd-empty">
        <GitBranch size={28} aria-hidden="true" />
        <p>Nothing is published yet.</p>
        <button type="button" className="arena-primary" onClick={() => openTab('new')}><Plus size={16} aria-hidden="true" /> New</button>
      </div>}

      {live.length > 0 && <div className="lbd-picker" role="radiogroup" aria-label="Choose a published bracket">
        {live.map(entry => {
          const progress = progressOf(entry);
          const image = art(entry);
          const chosen = entry.id === bracket?.id;
          return <button key={entry.id} type="button" role="radio" aria-checked={chosen} data-bracket-id={entry.id}
            className={`lbd-card${chosen ? ' is-chosen' : ''}${progress.champion ? ' is-finished' : ''}`} onClick={() => { setBracketId(entry.id); setMatchId(null); }}>
            {image ? <img src={image} alt="" /> : <span className="lbd-card-blank"><GitBranch size={26} /></span>}
            <span className="lbd-card-body">
              <span className="lbd-card-top">
                <span className="lbd-card-game">{gameLabel(entry)}</span>
                {progress.live > 0 && <span className="adp-pill is-live"><i className="lbd-live-dot" /> {progress.live} live</span>}
              </span>
              <strong>{entry.title}</strong>
              {progress.champion ? <small className="lbd-card-champ"><Trophy size={12} aria-hidden="true" /> {progress.champion}</small> : <small>{kind(entry)}</small>}
              <span className="lbd-progress" aria-label={`${progress.played} of ${progress.total} ${entry.placement ? 'games' : 'matches'} played`}>
                <i style={{ width: `${progress.total ? (progress.played / progress.total) * 100 : 0}%` }} />
              </span>
              <small>{progress.played} of {progress.total} {entry.placement ? 'games played' : 'played'}</small>
            </span>
          </button>;
        })}
      </div>}

      {bracket && <div className="lbd-actions-bar">
        <span className="lbd-actions-title"><strong>{bracket.title}</strong><small>{gameLabel(bracket)} · {kind(bracket)}</small></span>
        <span className="lbd-board-actions">
          {bracketChampion && <button type="button" className="arena-primary arena-sm" onClick={() => setCelebrating(bracket.id)}><Trophy size={14} aria-hidden="true" /> Champion</button>}
          {!bracket.placement && <button type="button" className="arena-outline arena-sm" onClick={() => onEdit(bracket)}><Edit2 size={14} aria-hidden="true" /> Edit bracket</button>}
          <a className="arena-outline arena-sm" href={`#/arena/brackets?bracket=${encodeURIComponent(bracket.id)}`} target="_blank" rel="noreferrer">
            <ExternalLink size={14} aria-hidden="true" /> Spectator view
          </a>
          <button type="button" className="arena-outline arena-sm arena-danger-text" onClick={() => onRemove(bracket)}><Trash2 size={14} aria-hidden="true" /> Remove from live</button>
        </span>
      </div>}

      {bracket?.placement && <div className="lbd-work is-br">
        <section className="lbd-board lbd-br-board" aria-label={`${bracket.title} standings`}>
          <PlacementStandingsView key={bracket.id} event={bracket.placement} />
        </section>
        <aside className="lbd-side">
          <BrResults key={bracket.id} event={bracket}
            onSaved={(placement, message) => { showToast(`${message} Spectators updated.`, 'success'); afterSave({ ...bracket, placement }); }}
            onError={message => showToast(message, 'error')} />
        </aside>
      </div>}

      {bracket && !bracket.placement && <div className="lbd-work">
        <section className="lbd-board" aria-label={`${bracket.title} bracket`}>
          <div className="viewer-bracket-board lbd-bracket">
            <TournamentBracketCanvas key={bracket.id} rounds={rounds} appearance={bracket.appearance}
              exportTitle={bracket.title} exportSubtitle={`${gameLabel(bracket)} · ${kind(bracket)}`}
              pick={{ canPick: entry => scorable.has(entry.id), selectedMatchId: match?.id }}
              onSelectMatch={entry => pick(entry.id)} />
          </div>
          <div className="lbd-board-bar">
            <span className="lbd-legend">Click a match to score it or set its time.</span>
          </div>
        </section>

        <aside className="lbd-side">
          <ResultPanel key={match ? `${bracket.id}:${match.id}:${match.score.team1Score}-${match.score.team2Score}` : 'none'} bracket={bracket} match={match}
            onSaved={(saved, id) => {
              const after = saved.matches.find(entry => entry.id === id);
              showToast(after?.status === 'completed' ? `${[after.team1, after.team2].find(team => team?.id === after.winnerId)?.name ?? 'Winner'} wins. Spectators updated.` : 'Score saved. Spectators updated.', 'success');
              afterSave(saved);
            }}
            onError={message => showToast(message, 'error')} />
          {match && <SchedulePanel key={`${bracket.id}:${match.id}:${match.scheduledDate}:${match.scheduledTime}:${match.scheduledEndTime ?? ''}`} bracket={bracket} match={match}
            onSaved={message => showToast(message, 'success')} onError={message => showToast(message, 'error')} />}

          <div className="lbd-list">
            <div className="ah-chips lbd-filters" role="group" aria-label="Show matches">
              {([['todo', 'To play'], ['live', 'Live'], ['played', 'Played']] as const).map(([id, label]) =>
                <button key={id} type="button" className="ah-chip" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label} <span className="ah-chip-count">{lists[id].length}</span></button>)}
            </div>
            <ul aria-label="Matches">
              {lists[filter].length === 0 && <li className="adp-note lbd-list-empty">{filter === 'todo' ? 'No match is waiting for a result.' : filter === 'live' ? 'No match is live.' : 'No results yet.'}</li>}
              {lists[filter].map(entry => {
                const [label, tone] = statusOf(entry);
                return <li key={entry.id}>
                  <button type="button" className={`lbd-row${entry.id === match?.id ? ' is-chosen' : ''}`} aria-current={entry.id === match?.id || undefined} onClick={() => pick(entry.id)}>
                    <span className="lbd-row-name"><strong>{entry.team1?.name || 'TBD'} vs {entry.team2?.name || 'TBD'}</strong><small>{matchName(entry)} · {entry.roundName}</small></span>
                    <span className="lbd-row-score">{entry.score.team1Score}–{entry.score.team2Score}</span>
                    <span className={`adp-pill ${tone}`}>{label}</span>
                  </button>
                </li>;
              })}
            </ul>
          </div>
        </aside>
      </div>}
    </div>}

    {champion && <ChampionCelebration champion={champion} onClose={() => setCelebrating(null)}
      onPhoto={async photo => { await firestoreService.saveTeamPhoto(champion.bracketId, champion.teamId, photo); showToast(photo ? 'Team picture saved.' : 'Team picture removed.', 'success'); }} />}
  </div>;
}

function ResultPanel({ bracket, match, onSaved, onError }: {
  bracket: BracketDraft; match: Match | null; onSaved: (saved: BracketDraft, matchId: string) => void; onError: (message: string) => void;
}) {
  const [scores, setScores] = useState<[number, number]>(() => match ? [match.score.team1Score, match.score.team2Score] : [0, 0]);
  const [saving, setSaving] = useState(false);
  if (!match) return <div className="lbd-result is-empty"><p className="adp-note">Pick a match on the board or in the list.</p></div>;

  const target = seriesWinsNeeded(match.matchFormat);
  const ready = canScoreMatch(match);
  const changed = scores[0] !== match.score.team1Score || scores[1] !== match.score.team2Score;
  const winner = scores[0] >= target ? 1 : scores[1] >= target ? 2 : 0;
  const [label, tone] = statusOf(match);
  const set = (slot: 0 | 1, value: number) => setScores(current => {
    const next: [number, number] = [...current];
    next[slot] = Math.max(0, Math.min(target, value));
    // Only one side can hold the winning score.
    if (next[slot] === target && next[1 - slot] === target) next[1 - slot] = target - 1;
    return next;
  });

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try { onSaved(await firestoreService.savePublishedMatchResult(bracket.id, match.id, scores[0], scores[1]), match.id); }
    catch (error) { onError(errorMessage(error, 'The result was not saved. Try again.')); setSaving(false); }
  };

  const side = (slot: 0 | 1) => {
    const team = slot === 0 ? match.team1 : match.team2;
    return <div className={`lbd-team${winner === slot + 1 ? ' is-winner' : ''}`}>
      <BracketTeamBadge name={team?.name} badge={team ? bracket.appearance?.teams?.[team.id] : undefined} empty={!team} />
      <strong>{team?.name || 'TBD'}</strong>
      <span className="lbd-stepper">
        <button type="button" className="adp-round" aria-label={`Remove a game from ${team?.name}`} disabled={!ready || saving || scores[slot] === 0} onClick={() => set(slot, scores[slot] - 1)}><Minus size={16} /></button>
        <output aria-label={`${team?.name} score`}>{scores[slot]}</output>
        <button type="button" className="adp-round" aria-label={`Add a game to ${team?.name}`} disabled={!ready || saving || scores[slot] === target} onClick={() => set(slot, scores[slot] + 1)}><Plus size={16} /></button>
      </span>
      <button type="button" className={`lbd-won${winner === slot + 1 ? ' is-on' : ''}`} disabled={!ready || saving} aria-pressed={winner === slot + 1}
        onClick={() => setScores(winnerScores({ ...match, score: { ...match.score, team1Score: scores[0], team2Score: scores[1] } }, (slot + 1) as 1 | 2))}>
        <Trophy size={14} aria-hidden="true" /> Won
      </button>
    </div>;
  };

  return <section className="lbd-result" aria-label="Match result">
    <header>
      <span><strong>{matchName(match)}</strong><small>{match.roundName} · {match.matchFormat} · first to {target}</small></span>
      <span className={`adp-pill ${tone}`}>{label}</span>
    </header>
    {ready ? <>{side(0)}{side(1)}</> : <p className="adp-note">Waiting for both teams. The earlier match decides who plays here.</p>}
    {ready && <div className="lbd-result-actions">
      <button type="button" className="arena-primary" disabled={!changed || saving} onClick={() => void save()}>
        {saving ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />} Save result
      </button>
      {changed && !saving && <button type="button" className="arena-outline" onClick={() => setScores([match.score.team1Score, match.score.team2Score])}>Undo</button>}
      {!changed && (match.score.team1Score > 0 || match.score.team2Score > 0) && <button type="button" className="arena-outline" disabled={saving}
        onClick={() => setScores([0, 0])}><RotateCcw size={14} aria-hidden="true" /> Reset to 0–0</button>}
    </div>}
  </section>;
}

/** Date and time for the picked match, saved straight to the live bracket. Only matches that have not started. */
function SchedulePanel({ bracket, match, onSaved, onError }: {
  bracket: BracketDraft; match: Match; onSaved: (message: string) => void; onError: (message: string) => void;
}) {
  const [date, setDate] = useState(match.scheduledDate && /^\d{4}-\d{2}-\d{2}$/.test(match.scheduledDate) ? match.scheduledDate : '');
  const [start, setStart] = useState(/^\d{2}:\d{2}$/.test(match.scheduledTime || '') ? match.scheduledTime! : '');
  const [end, setEnd] = useState(match.scheduledEndTime || '');
  const [saving, setSaving] = useState(false);
  if (!canEditMatchSchedule(match)) return null;
  const changed = date !== (match.scheduledDate || '') || start !== (match.scheduledTime || '') || end !== (match.scheduledEndTime || '');
  const badEnd = Boolean(start && end && end <= start);
  const save = async () => {
    if (saving || !date || !start || badEnd) return;
    setSaving(true);
    try {
      await firestoreService.savePublishedMatchSchedules(bracket.id, [{ id: match.id, scheduledDate: date, scheduledTime: start, scheduledEndTime: end }]);
      onSaved(`${matchName(match)} set for ${date}, ${clockLabel(Number(start.slice(0, 2)) * 60 + Number(start.slice(3)))}. Spectators updated.`);
    } catch (problem) { onError(errorMessage(problem, 'The time was not saved. Try again.')); }
    finally { setSaving(false); }
  };
  return <section className="lbd-when" aria-label="Match schedule">
    <strong><Calendar size={15} aria-hidden="true" /> When</strong>
    <div className="lbd-when-fields">
      <label><Req>Date</Req><input type="date" required value={date} onChange={e => setDate(e.target.value)} /></label>
      <label><Req>Start</Req><TimeField required value={start} onChange={setStart} /></label>
      <label><span>End <small>optional</small></span><TimeField value={end} onChange={setEnd} /></label>
    </div>
    {badEnd && <p className="adp-note lbd-when-error" role="alert">End must be after the start.</p>}
    <button type="button" className="arena-outline" disabled={!changed || !date || !start || badEnd || saving} onClick={() => void save()}>
      {saving ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />} Save time
    </button>
  </section>;
}

/** "Was live" and whether the schedule is ready, so a draft shows at a glance if it can be published as is. */
function DraftChips({ draft }: { draft: BracketDraft }) {
  const missing = draft.placement ? 0 : missingMatchSchedules(draft.matches).length;
  return <span className="lbd-draft-chips">
    {draft.replacedAt && <span className="lbd-chip is-was-live" title={`Replaced ${new Date(draft.replacedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })}`}>
      <RotateCcw size={11} aria-hidden="true" /> Was live</span>}
    {!draft.placement && (missing
      ? <span className="lbd-chip is-todo"><Calendar size={11} aria-hidden="true" /> {missing} to schedule</span>
      : <span className="lbd-chip is-ready"><Check size={11} aria-hidden="true" /> Schedule ready</span>)}
  </span>;
}

/** The 3D preview beside New and Drafts: a bracket or a lobby in the game's colours, with one short caption. */
function StagePanel({ make, draft, teams }: { make?: (typeof MAKE)[number]; draft?: BracketDraft; teams: number }) {
  const theme = CHAMPION_THEMES[make?.id ?? 'other'];
  const lobby = make?.id === 'codm-br';
  return <div className="lbd-stage" style={{ '--a': theme.primary, '--b': theme.secondary } as React.CSSProperties}>
    {make && <img key={make.id} className="lbd-stage-art" src={make.art} alt="" />}
    <StudioPreview kind={lobby ? 'br' : 'bracket'} teams={teams} primary={theme.primary} secondary={theme.secondary}
      playKey={`${make?.id ?? 'none'}:${draft?.id ?? ''}:${teams}`} className="lbd-stage-3d" />
    <div className="lbd-stage-caption" key={`${make?.id}:${draft?.id ?? ''}`}>
      <small>{draft ? 'Draft' : 'Preview'} · {lobby ? 'Lobby' : 'Bracket'}</small>
      <strong>{draft ? draft.title : make?.name}</strong>
      <span>{lobby ? `${teams} squads, one lobby. Points for placing and kills.` : `${teams} teams. Win to move right, last team takes the trophy.`}</span>
    </div>
  </div>;
}
