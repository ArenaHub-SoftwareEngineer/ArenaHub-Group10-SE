import React, { useState } from 'react';
import { firestoreService } from '../../lib/firestore';
import { publicationGameKey } from '../../lib/bracketPublication';
import { canEditMatchSchedule, hasMatchSchedule, isSchedulableMatch } from '../../lib/streamSchedule';
import { scheduleMatches } from '../../lib/formats/placement';
import type { BracketDraft, GameTitle } from '../../lib/types';
import { GAME_ARTWORK } from '../common/GameArtworkTiles';
import { bracketArt } from '../common/TournamentPicker';
import { Check } from '../ui/Icons';
import { DraftScheduleCalendar } from './DraftScheduleCalendar';
import { ScheduleUpNext } from '../common/SchedulePage';
import '../common/schedule.css';
import './adminPoster.css';
import './schedulePoster.css';

const gameFor = (bracket: BracketDraft) => {
  const key = publicationGameKey(bracket);
  return GAME_ARTWORK.find(game => `game-${game.id}` === key)?.id ?? key;
};

const SHORT_NAME: Record<string, string> = { mlbb: 'MLBB', dota2: 'Dota 2', 'codm-mp': 'CODM Multiplayer', 'codm-br': 'CODM Battle Royale' };

/**
 * Staff schedule (#/admin/schedule). Poster header, one row of game tabs, a strip of counts that says
 * what still needs doing, then the same Up next face-off and month calendar as before.
 */
export function PublishedSchedulePage({ brackets, games, bracketId, onChoose }: {
  brackets: BracketDraft[];
  games: GameTitle[];
  bracketId?: string | null;
  onChoose: (id: string) => void;
}) {
  const [game, setGame] = useState('');
  const requested = brackets.find(bracket => bracket.id === bracketId);
  const group = new Map<string, BracketDraft[]>();
  for (const bracket of brackets) {
    const id = gameFor(bracket);
    const known = group.get(id) ?? [];
    known.push(bracket);
    group.set(id, known);
  }
  const firstPublishedGame = GAME_ARTWORK.find(option => group.has(option.id))?.id ?? group.keys().next().value;
  const selectedGame = requested ? gameFor(requested) : game || firstPublishedGame || '';
  const available = group.get(selectedGame) ?? [];
  const selected = requested ?? available[0];
  // Battle Royale events list their lobby games here, so they are scheduled the same way as bracket matches.
  const matches = selected ? scheduleMatches(selected).filter(isSchedulableMatch) : [];
  const unscheduled = matches.filter(match => canEditMatchSchedule(match) && !hasMatchSchedule(match)).length;
  const scheduled = matches.filter(match => hasMatchSchedule(match)).length;
  const live = matches.filter(match => match.status === 'live').length;
  const played = matches.filter(match => match.status === 'completed').length;

  function selectGame(id: string) {
    setGame(id);
    if (id !== selectedGame || !requested) onChoose(group.get(id)?.[0]?.id ?? '');
  }

  // The four event games always show (greyed when nothing is published), then any custom game with a bracket.
  const tabs = [
    ...GAME_ARTWORK.map(option => ({ id: option.id, name: SHORT_NAME[option.id] ?? option.name, full: option.name, art: option.image as string | undefined })),
    ...[...group].filter(([id]) => !GAME_ARTWORK.some(option => option.id === id)).map(([id, entries]) => {
      const bracket = entries[0];
      const art = bracketArt(bracket) || games.find(entry =>
        (bracket.gameId !== 'game-custom' && bracket.gameId === entry.id) || entry.name.trim().toLowerCase() === bracket.gameName.trim().toLowerCase()
      )?.bannerImage;
      return { id, name: bracket.gameName, full: bracket.gameName, art };
    }),
  ];
  const gameName = tabs.find(tab => tab.id === selectedGame)?.full ?? selected?.gameName ?? '';

  return <div className="module-page schedule-page published-schedule-page adp sch">
    <header className="adp-head">
      <span className="adp-giant" aria-hidden="true">Schedule</span>
      <div className="adp-title">
        <h1>Match <span className="is-thin">schedule</span></h1>
        <p>Pick a game, then click a day to add or change match times. All times are Manila time.</p>
      </div>
    </header>

    <nav className="bracket-game-tabs sch-tabs" role="group" aria-label="Schedule games">
      {tabs.map(tab => {
        const has = group.has(tab.id);
        const active = tab.id === selectedGame;
        const liveHere = (group.get(tab.id) ?? []).some(bracket => bracket.matches.some(match => match.status === 'live'));
        return <button key={tab.id} type="button" className={`bracket-game-tab${active ? ' is-active' : ''}${has ? '' : ' is-empty'}`}
          aria-pressed={active} title={tab.full} onClick={() => selectGame(tab.id)}>
          {tab.art ? <img src={tab.art} alt="" /> : <span className="bracket-game-tab-blank" />}
          <span className="sch-tab-text"><strong>{tab.name}</strong><small>{has ? 'Published' : 'Not published'}</small></span>
          {liveHere && <span className="bracket-game-tab-live"><i />Live</span>}
        </button>;
      })}
    </nav>

    {selected ? <section className="published-schedule-calendar sch-board" aria-label="Manage match schedule">
      <header className="sch-board-head">
        <span className="sch-board-name">
          {!selected.title.toLowerCase().includes(gameName.toLowerCase()) && <small>{gameName}</small>}
          <strong>{selected.title}</strong>
        </span>
        {available.length > 1 && <label className="module-form schedule-bracket-choice">Bracket
          <select value={selected.id} onChange={event => onChoose(event.target.value)}>
            {available.map(bracket => <option key={bracket.id} value={bracket.id}>{bracket.title}</option>)}
          </select>
        </label>}
      </header>
      <ul className="sch-stats" aria-label="Schedule summary">
        <li className={unscheduled ? 'is-warning' : 'is-success'}>
          <b>{unscheduled ? unscheduled : <Check size={36} strokeWidth={3.5} aria-hidden="true" />}</b>
          <span>{unscheduled ? 'Need a time' : 'All have a time'}</span>
          <small>{unscheduled ? 'Click a day below to add them' : 'Nothing left to schedule'}</small>
        </li>
        <li className="is-brand"><b>{scheduled}</b><span>Scheduled</span><small>of {matches.length} {selected.placement ? 'games' : 'matches'}</small></li>
        <li className={live ? 'is-live' : 'is-muted'}><b>{live}</b><span>Live now</span><small>{played} played so far</small></li>
      </ul>
      <ScheduleUpNext brackets={[selected]} />
      <DraftScheduleCalendar key={selected.id} published bracket={selected} game={{ id: selected.gameId, name: selected.gameName }}
        matches={matches} onApply={updates => selected.placement
          ? firestoreService.savePlacementSchedules(selected.id, updates)
          : firestoreService.savePublishedMatchSchedules(selected.id, updates)} />
    </section> : <p className="adp-empty" role="status">
      {selectedGame ? `No bracket is published for ${gameName || 'this game'} yet. Publish one in Brackets, and its matches show here.` : 'Match schedules appear here once a bracket is published.'}
    </p>}
  </div>;
}
