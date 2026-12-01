// CODM Battle Royale in Bracket Studio. BR is not a bracket: every squad drops into the same lobby each game and
// scores placement points plus points per elimination (how community CODM BR cups, PUBG Mobile and Free Fire
// leagues score). Two finishes are offered:
//   - Most points after the last game (a fixed number of games, the usual cup format), or
//   - Match point: reach a target, then win a game (the Garena Battle Royale Cup's "Endgame" final).
// BrCreateForm makes the event (save as draft or publish); BrResults enters each game's placements and eliminations.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BracketDraft } from '../../../lib/types';
import { firestoreService } from '../../../lib/firestore';
import {
  computeStandings, createPlacementEvent, matchPointOf, MAX_GAMES, MAX_KILLS, MAX_LOBBY_TEAMS, onMatchPoint, placementChampion, POINT_PRESETS, recordGame,
  type PlacementConfig, type PlacementEvent, type PlacementGame, type PlacementResult,
} from '../../../lib/formats/placement';
import { fingerprint } from '../../../lib/data/tournamentDocs';
import { errorMessage } from '../../../lib/errors';
import { TimeField } from '../../ui/TimeField';
import { Req } from '../../ui/Req';
import { Check, LoaderCircle, Minus, Plus, RotateCcw, Save, Trophy, X } from '../../ui/Icons';
import '../../spectator/placement.css';

type Row = { placement: string; kills: string };
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
type Finish = 'points' | 'endgame' | 'match-point';

/** Parses "Squad name, CCS" lines. The college code is optional. */
export function parseSquads(text: string) {
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    const [name, college = ''] = line.split(/\s*[,|]\s*/);
    return { name, collegeCode: college };
  });
}

const squadsText = (draft?: BracketDraft | null) => draft?.placement?.teams.map(team => team.collegeCode ? `${team.name}, ${team.collegeCode}` : team.name).join('\n') ?? '';
// New CODM BR events start on the pro table (PMGC and the Garena Battle Royale Cup 2026).
const DEFAULT_PRESET = POINT_PRESETS.find(p => p.id === 'standard') ?? POINT_PRESETS[0];
const presetOf = (config?: PlacementConfig) => POINT_PRESETS.find(p => config && p.config.killPoints === config.killPoints && p.config.pointsTable.join() === config.pointsTable.join())?.id ?? (config ? 'custom' : DEFAULT_PRESET.id);

export function BrCreateForm({ initial, replacing, onSaved, onPublished, onCancel }: {
  /** A saved BR draft to continue. */
  initial?: BracketDraft | null;
  /** The CODM BR event that is live now, which publishing replaces. */
  replacing?: BracketDraft;
  onSaved: (draft: BracketDraft) => void;
  onPublished: (published: BracketDraft) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [squads, setSquads] = useState(() => squadsText(initial));
  const [games, setGames] = useState(initial?.placement?.games.length ?? 6);
  const [presetId, setPresetId] = useState(() => presetOf(initial?.placement?.config));
  const [config, setConfig] = useState<PlacementConfig>(() => initial?.placement?.config ?? DEFAULT_PRESET.config);
  const [finish, setFinish] = useState<Finish>(initial?.placement?.config.matchPointAfter ? 'endgame' : initial?.placement?.config.matchPoint ? 'match-point' : 'points');
  const [matchPoint, setMatchPoint] = useState(String(initial?.placement?.config.matchPoint ?? 80));
  const [dayOne, setDayOne] = useState(String(initial?.placement?.config.matchPointAfter ?? 5));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'publish'>('');
  const [confirming, setConfirming] = useState(false);
  const count = parseSquads(squads).length;

  const choosePreset = (id: string) => {
    setPresetId(id);
    const preset = POINT_PRESETS.find(p => p.id === id);
    if (preset) setConfig({ ...preset.config, pointsTable: [...preset.config.pointsTable] });
  };
  const setPlacePoints = (index: number, value: string) => { setPresetId('custom'); setConfig(c => ({ ...c, pointsTable: c.pointsTable.map((p, i) => i === index ? Math.max(0, Math.floor(Number(value) || 0)) : p) })); };

  const build = () => {
    const event = createPlacementEvent({
      title, teams: parseSquads(squads), games,
      config: { pointsTable: config.pointsTable, killPoints: config.killPoints,
        ...(finish === 'match-point' ? { matchPoint: Math.floor(Number(matchPoint)) } : {}),
        ...(finish === 'endgame' ? { matchPointAfter: Math.floor(Number(dayOne)) } : {}) },
    });
    // Keep the draft's id so saving again updates the same draft instead of adding another.
    return initial ? { ...event, id: initial.id, placement: { ...event.placement!, teams: event.placement!.teams, games: event.placement!.games.map((g, i) => ({ ...g, id: `${initial.id}-G${i + 1}` })) } } : event;
  };

  const save = async () => {
    setError(''); setBusy('save');
    try { onSaved(await firestoreService.saveBracketDraft(build())); }
    catch (problem) { setError(errorMessage(problem, 'Check the event details.')); }
    finally { setBusy(''); }
  };
  const review = (event: React.FormEvent) => {
    event.preventDefault(); setError('');
    try { build(); setConfirming(true); }
    catch (problem) { setError(errorMessage(problem, 'Check the event details.')); }
  };
  const publish = async () => {
    setBusy('publish'); setError('');
    try { onPublished(await firestoreService.publishBracket(build(), 'Call of Duty: Mobile Battle Royale', 'game-codm-br')); }
    catch (problem) { setError(errorMessage(problem, 'The event was not published. Try again.')); setConfirming(false); }
    finally { setBusy(''); }
  };

  return <form className="arena-panel module-form brx-form" onSubmit={review} aria-labelledby="brx-create-title">
    <h2 id="brx-create-title">{initial ? 'Battle Royale draft' : 'New Battle Royale lobby'}</h2>
    <p className="adp-note">Every squad plays every game in one lobby (CODM BR holds 100 players: 25 squads of four). Points come from placement and eliminations.</p>
    {finish !== 'points' && <p className="field-hint">If nobody wins on match point by the last scheduled game, the most points wins.</p>}
    <label><Req>Event title</Req><input required minLength={3} maxLength={160} value={title} onChange={e => setTitle(e.target.value)} placeholder="Intercollege Esports Week: CODM BR" /></label>
    <label><Req>Squads, one per line</Req>
      <textarea required rows={7} value={squads} onChange={e => setSquads(e.target.value)} placeholder={'CCS Codebreakers, CCS\nCOE Ironclads, COE\nCN Lifeguards, CN'} />
      <span className="field-hint">Squad name, then a comma and the college code. Up to {MAX_LOBBY_TEAMS} squads (100 players). {count} entered.</span>
    </label>

    <fieldset className="brx-finish">
      <legend><Req>How the champion is decided</Req></legend>
      <label className={`brx-finish-card${finish === 'points' ? ' is-on' : ''}`}>
        <input type="radio" name="brx-finish" checked={finish === 'points'} onChange={() => setFinish('points')} />
        <strong>Most points</strong><small>Play a set number of games. Highest total wins.</small>
      </label>
      <label className={`brx-finish-card${finish === 'endgame' ? ' is-on' : ''}`}>
        <input type="radio" name="brx-finish" checked={finish === 'endgame'} onChange={() => setFinish('endgame')} />
        <strong>EndGame (pro finals)</strong><small>After Day 1 the target is the leader + 10. On target, win a game to take the title.</small>
      </label>
      <label className={`brx-finish-card${finish === 'match-point' ? ' is-on' : ''}`}>
        <input type="radio" name="brx-finish" checked={finish === 'match-point'} onChange={() => setFinish('match-point')} />
        <strong>Fixed match point</strong><small>You set the target. On target, win a game to take the title.</small>
      </label>
    </fieldset>
    <div className="operations-two-fields">
      <label><Req>{finish === 'points' ? 'Games' : 'Games scheduled (most)'}</Req>
        <select value={games} onChange={e => setGames(Number(e.target.value))}>{Array.from({ length: MAX_GAMES }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n} game{n === 1 ? '' : 's'}</option>)}</select>
      </label>
      {finish === 'endgame' && <label><Req>Day 1 games</Req>
        <input type="number" inputMode="numeric" required min={1} max={games - 1} value={dayOne} onChange={e => setDayOne(e.target.value)} />
      </label>}
      {finish === 'match-point' && <label><Req>Match point (points)</Req>
        <input type="number" inputMode="numeric" required min={10} max={999} value={matchPoint} onChange={e => setMatchPoint(e.target.value)} />
      </label>}
    </div>

    <label>Points system
      <select value={presetId} onChange={e => choosePreset(e.target.value)}>
        {POINT_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
        {presetId === 'custom' && <option value="custom">Custom</option>}
      </select>
    </label>
    <details className="brx-points">
      <summary>Edit points per place</summary>
      <fieldset className="placement-points-grid"><legend className="field-hint">Points by placement</legend>
        {config.pointsTable.map((points, i) => <label key={i}>#{i + 1}<input type="number" inputMode="numeric" min={0} max={100} value={points} onChange={e => setPlacePoints(i, e.target.value)} /></label>)}
        <button type="button" className="arena-text-button" disabled={config.pointsTable.length >= MAX_LOBBY_TEAMS} onClick={() => { setPresetId('custom'); setConfig(c => ({ ...c, pointsTable: [...c.pointsTable, 0] })); }}>Add place</button>
        {config.pointsTable.length > 1 && <button type="button" className="arena-text-button" onClick={() => { setPresetId('custom'); setConfig(c => ({ ...c, pointsTable: c.pointsTable.slice(0, -1) })); }}>Remove last</button>}
      </fieldset>
      <label>Points per elimination
        <input type="number" inputMode="numeric" min={0} max={10} value={config.killPoints} onChange={e => { setPresetId('custom'); setConfig(c => ({ ...c, killPoints: Math.max(0, Math.floor(Number(e.target.value) || 0)) })); }} />
      </label>
    </details>

    {error && <p className="module-error" role="alert">{error}</p>}
    {confirming ? <div className="brx-confirm" role="group" aria-label="Publish this Battle Royale event">
      <p><strong>Publish to spectators?</strong> {count} squads, {games} games.{replacing && replacing.id !== initial?.id ? ` This replaces "${replacing.title}".` : ''}</p>
      <div className="dialog-actions">
        <button type="button" className="arena-outline" disabled={!!busy} onClick={() => setConfirming(false)}>Back</button>
        <button type="button" className="arena-primary" disabled={!!busy} onClick={() => void publish()}>
          {busy === 'publish' ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Trophy size={16} aria-hidden="true" />} Publish event
        </button>
      </div>
    </div> : <div className="dialog-actions">
      <button type="button" className="arena-outline" disabled={!!busy} onClick={onCancel}>Cancel</button>
      <button type="button" className="arena-outline" disabled={!!busy} onClick={() => void save()}>
        {busy === 'save' ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />} Save draft
      </button>
      <button className="arena-primary" disabled={!!busy}><Check size={16} aria-hidden="true" /> Review and publish</button>
    </div>}
  </form>;
}

/** One game's placements and eliminations for a live BR event. Saves straight to the published event. */
export function BrResults({ event, onSaved, onError }: {
  event: BracketDraft;
  onSaved: (placement: PlacementEvent, message: string) => void;
  onError: (message: string) => void;
}) {
  const placement = event.placement!;
  const [gameId, setGameId] = useState('');
  const game = placement.games.find(g => g.id === gameId) || placement.games.find(g => g.status !== 'completed') || placement.games[0];
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [status, setStatus] = useState<PlacementGame['status']>('upcoming');
  const [when, setWhen] = useState({ date: '', time: '' });
  const [saving, setSaving] = useState(false);
  const champion = placementChampion(placement);
  const matchPointIds = new Set(onMatchPoint(placement));

  // Reload the form only when this game's saved data changes, never over results still being typed.
  const savedKey = fingerprint([event.id, placement.teams.map(t => t.id), game]);
  const loadedKey = useRef('');
  const loadedGame = useRef('');
  const dirty = useRef(false);
  useLayoutEffect(() => {
    if (!game || savedKey === loadedKey.current) return;
    loadedKey.current = savedKey;
    const key = `${event.id}|${game.id}`;
    if (key === loadedGame.current && dirty.current) return;
    loadedGame.current = key; dirty.current = false;
    if (gameId !== game.id) setGameId(game.id);
    setRows(Object.fromEntries(placement.teams.map(team => {
      const result = game.results.find(r => r.teamId === team.id);
      return [team.id, { placement: result ? String(result.placement) : '', kills: result ? String(result.kills) : '' }];
    })));
    setStatus(game.status); setWhen({ date: game.scheduledDate || '', time: game.scheduledTime || '' });
  }, [savedKey]);
  useEffect(() => { dirty.current = false; }, [event.id]);

  const edit = (teamId: string, field: keyof Row, value: string) => {
    dirty.current = true;
    setRows(r => ({ ...r, [teamId]: { ...(r[teamId] || { placement: '', kills: '' }), [field]: value } }));
  };
  const toResults = (): PlacementResult[] => placement.teams.flatMap(team => {
    const row = rows[team.id];
    if (!row || row.placement.trim() === '') return [];
    return [{ teamId: team.id, placement: Number(row.placement), kills: row.kills.trim() === '' ? 0 : Number(row.kills) }];
  });
  const preview = useMemo(() => {
    try { return computeStandings(recordGame(placement, game.id, toResults(), 'completed')).slice(0, 3); }
    catch { return null; }
  }, [rows, placement, game?.id]);
  // Finishing order is entered by tapping squads in order: each tap gives the next free place, tapping again clears it.
  const places = Object.values(rows).map(r => Number(r.placement)).filter(n => n > 0);
  const nextPlace = (() => { let n = 1; while (places.includes(n)) n++; return n; })();
  const togglePlace = (teamId: string) => {
    const current = Number(rows[teamId]?.placement) || 0;
    if (!current && nextPlace > placement.teams.length) return;
    edit(teamId, 'placement', current ? '' : String(nextPlace));
  };
  const undoLast = () => {
    const last = Math.max(0, ...places);
    const teamId = Object.entries(rows).find(([, r]) => Number(r.placement) === last)?.[0];
    if (teamId) edit(teamId, 'placement', '');
  };
  const clearPlaces = () => { dirty.current = true; setRows(r => Object.fromEntries(Object.entries(r).map(([id, row]) => [id, { ...row, placement: '' }]))); };
  const setKills = (teamId: string, value: number) => edit(teamId, 'kills', String(Math.max(0, Math.min(MAX_KILLS, value))));
  const pointsFor = (row: Row) => {
    const place = Number(row.placement);
    if (!place) return null;
    return (placement.config.pointsTable[place - 1] ?? 0) + (Number(row.kills) || 0) * placement.config.killPoints;
  };

  const save = async (submit: React.FormEvent) => {
    submit.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const next = recordGame(placement, game.id, toResults(), status);
      const withSchedule: PlacementEvent = { ...next, games: next.games.map(g => g.id === game.id ? { ...g, scheduledDate: when.date || undefined, scheduledTime: when.time || undefined } : g) };
      await firestoreService.savePlacementEvent(event.id, withSchedule, `Battle Royale "${event.title}": ${game.label} saved as ${status}`);
      dirty.current = false;
      if (status === 'completed') {
        const following = withSchedule.games.find(g => g.id !== game.id && g.status !== 'completed');
        if (following) setGameId(following.id);
      }
      onSaved(withSchedule, `${game.label} saved${status === 'completed' ? '. Standings updated.' : '.'}`);
    } catch (problem) { onError(errorMessage(problem, 'Could not save these results.')); }
    finally { setSaving(false); }
  };

  return <form className="lbd-result brx-results" onSubmit={save} aria-label="Game results">
    <header>
      <span><strong>{game.label}</strong><small>{placement.teams.length} squads · {matchPointOf(placement) ? `match point ${matchPointOf(placement)}` : placement.config.matchPointAfter ? `EndGame target set after game ${placement.config.matchPointAfter}` : `${placement.games.length} games`}</small></span>
      <span className={`adp-pill ${game.status === 'completed' ? 'is-success' : game.status === 'live' ? 'is-live' : 'is-neutral'}`}>{game.status === 'completed' ? 'Final' : game.status === 'live' ? 'Live' : 'Not played'}</span>
    </header>
    {champion && <p className="adp-note brx-done"><Trophy size={14} aria-hidden="true" /> {placement.teams.find(t => t.id === champion.teamId)?.name} won the event.</p>}

    <div className="ah-chips brx-games" role="group" aria-label="Choose a game">
      {placement.games.map(g => <button key={g.id} type="button" className="ah-chip" aria-pressed={g.id === game.id}
        onClick={() => { dirty.current = false; loadedKey.current = ''; setGameId(g.id); }}>
        {g.label.replace('Game ', 'G')}{g.status === 'completed' ? <Check size={12} aria-label="final" /> : g.status === 'live' ? <i className="lbd-live-dot" aria-label="live" /> : null}
      </button>)}
    </div>

    <div className="operations-two-fields brx-meta">
      <label>Status
        <select value={status} onChange={e => { dirty.current = true; setStatus(e.target.value as PlacementGame['status']); }}>
          <option value="upcoming">Not played</option><option value="live">Live</option><option value="completed">Final (counts)</option>
        </select>
      </label>
      <label>Date<input type="date" value={when.date} onChange={e => { dirty.current = true; setWhen(w => ({ ...w, date: e.target.value })); }} /></label>
      <label>Time<TimeField value={when.time} onChange={time => { dirty.current = true; setWhen(w => ({ ...w, time })); }} /></label>
    </div>

    <p className="brx-howto">Tap squads in the order they finished. Add kills with <b>+</b>.</p>
    <div className="brx-entry-head" aria-hidden="true"><span>Finish · squad</span><span>Kills</span><span>Pts</span></div>
    <ul className="brx-entry" aria-label="Finishing order and kills">
      {placement.teams.map(team => {
        const row = rows[team.id] || { placement: '', kills: '' };
        const place = Number(row.placement) || 0;
        const kills = Number(row.kills) || 0;
        const points = pointsFor(row);
        return <li key={team.id} className={place ? 'is-placed' : ''}>
          <button type="button" className={`brx-place${place === 1 ? ' is-first' : ''}`} aria-pressed={!!place} onClick={() => togglePlace(team.id)}
            aria-label={place ? `${team.name}, finished ${ordinal(place)}. Tap to clear` : `${team.name}. Tap to set as ${ordinal(nextPlace)}`}>
            <span className="brx-place-badge" aria-hidden="true">{place ? ordinal(place) : <Plus size={14} />}</span>
            <span className="brx-place-name">{team.name}{matchPointIds.has(team.id) && <span className="adp-pill is-warning brx-mp">Match point</span>}</span>
          </button>
          <span className="brx-kills">
            <button type="button" className="adp-round" aria-label={`One kill less for ${team.name}`} disabled={!kills} onClick={() => setKills(team.id, kills - 1)}><Minus size={14} /></button>
            <input type="number" inputMode="numeric" min={0} max={MAX_KILLS} aria-label={`${team.name} kills`} value={row.kills === '' ? '' : kills} placeholder="0"
              onChange={e => edit(team.id, 'kills', e.target.value)} />
            <button type="button" className="adp-round" aria-label={`One more kill for ${team.name}`} onClick={() => setKills(team.id, kills + 1)}><Plus size={14} /></button>
          </span>
          <span className="brx-pts" aria-label={points === null ? 'No finish yet' : `${points} points`}>{points ?? '\u2013'}</span>
        </li>;
      })}
    </ul>
    <div className="brx-entry-tools">
      <span>{places.length ? `${places.length} of ${placement.teams.length} placed` : 'No finishes yet'}{places.length < placement.teams.length ? ` · next tap = ${ordinal(nextPlace)}` : ''}</span>
      <button type="button" className="arena-outline arena-sm" disabled={!places.length} onClick={undoLast}><RotateCcw size={14} aria-hidden="true" /> Undo last</button>
      <button type="button" className="arena-outline arena-sm" disabled={!places.length} onClick={clearPlaces}><X size={14} aria-hidden="true" /> Clear</button>
    </div>
    <p className="field-hint">A squad with no finish did not play this game.</p>
    {preview && status === 'completed' && <p className="field-hint">Top three after saving: {preview.map(r => `${r.rank}. ${r.name} (${r.total})`).join(', ')}.</p>}
    <div className="lbd-result-actions">
      <button className="arena-primary" disabled={saving}>{saving ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />} Save {game.label}</button>
    </div>
  </form>;
}
