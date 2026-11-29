import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createPlacementEvent, onMatchPoint, placementChampion, POINT_PRESETS, recordGame, validateConfig, type PlacementEvent,
} from '../src/lib/formats/placement';
import { championGame, championOf } from '../src/lib/champion';
import { createBracketFromTeams } from '../src/lib/bracketUtils';
import { scoredMatch } from '../src/lib/liveResults';
import { updateMatchAndAdvance } from '../src/lib/bracketUtils';
import { fromDocs, toTournamentDoc } from '../src/lib/data/tournamentDocs';
import type { BracketDraft } from '../src/lib/types';

const squads = ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((name, i) => ({ name, collegeCode: ['CCS', 'COE', 'CN', 'CED'][i] }));
const standard = POINT_PRESETS.find(p => p.id === 'standard')!.config;
const ids = (e: PlacementEvent) => Object.fromEntries(e.teams.map(t => [t.name, t.id]));
/** Order is the finishing order; every squad gets `kills` eliminations. */
const play = (event: PlacementEvent, gameIndex: number, order: string[], kills = 0) => {
  const id = ids(event);
  return recordGame(event, event.games[gameIndex].id, order.map((name, i) => ({ teamId: id[name], placement: i + 1, kills })), 'completed');
};

test('the CODM BR cup preset is 10, 7 for 2nd-5th, 5 for 6th-15th, 3 for 16th-25th', () => {
  const cup = POINT_PRESETS.find(p => p.id === 'codm-cup')!.config;
  assert.equal(cup.pointsTable.length, 25);
  assert.deepEqual([cup.pointsTable[0], cup.pointsTable[1], cup.pointsTable[4], cup.pointsTable[5], cup.pointsTable[14], cup.pointsTable[15], cup.pointsTable[24]], [10, 7, 7, 5, 5, 3, 3]);
  validateConfig(cup);
});

test('most points: no champion until every game is final, then the leader', () => {
  let event = createPlacementEvent({ title: 'Points cup', teams: squads, games: 2, config: standard }).placement!;
  event = play(event, 0, ['Alpha', 'Bravo', 'Charlie', 'Delta']);
  assert.equal(placementChampion(event), null);
  event = play(event, 1, ['Alpha', 'Charlie', 'Bravo', 'Delta']);
  const champ = placementChampion(event);
  assert.equal(champ?.teamId, ids(event).Alpha);
  assert.equal(champ?.how, 'points');
});

test('most points: level squads are split by the tiebreakers (here the latest game)', () => {
  let event = createPlacementEvent({ title: 'Tie cup', teams: squads.slice(0, 2), games: 2, config: { pointsTable: [10, 10], killPoints: 0 } }).placement!;
  event = play(event, 0, ['Alpha', 'Bravo']);
  event = play(event, 1, ['Bravo', 'Alpha']);
  assert.equal(placementChampion(event)?.teamId, ids(event).Bravo);
});

test('match point: a win only counts once the squad started the game on the target', () => {
  let event = createPlacementEvent({ title: 'Endgame', teams: squads, games: 6, config: { ...standard, matchPoint: 20 } }).placement!;
  event = play(event, 0, ['Alpha', 'Bravo', 'Charlie', 'Delta']); // Alpha 10
  event = play(event, 1, ['Alpha', 'Bravo', 'Charlie', 'Delta']); // Alpha 20, but it was on 10 before this game
  assert.equal(placementChampion(event), null);
  assert.deepEqual(onMatchPoint(event), [ids(event).Alpha]);
  event = play(event, 2, ['Bravo', 'Alpha', 'Charlie', 'Delta']); // Bravo wins, not on match point yet (12 -> 22)
  assert.equal(placementChampion(event), null);
  event = play(event, 3, ['Alpha', 'Bravo', 'Charlie', 'Delta']);
  const champ = placementChampion(event);
  assert.equal(champ?.teamId, ids(event).Alpha);
  assert.equal(champ?.how, 'match-point');
  assert.equal(champ?.gameLabel, 'Game 4');
  assert.deepEqual(onMatchPoint(event), []);
});

test('the match point is validated and survives publishing', () => {
  assert.throws(() => validateConfig({ ...standard, matchPoint: 5 }), /match point/);
  const draft = createPlacementEvent({ title: 'Endgame cup', teams: squads, games: 3, config: { ...standard, matchPoint: 60 } });
  const back = fromDocs(toTournamentDoc({ ...draft, status: 'published' }, 1));
  assert.equal(back.placement?.config.matchPoint, 60);
});

test('a Battle Royale squad keeps its logo and team picture through publishing', () => {
  const draft = createPlacementEvent({ title: 'Logo cup', teams: squads, games: 3, config: standard });
  const id = draft.placement!.teams[0].id;
  const image = 'data:image/webp;base64,AAAA';
  const back = fromDocs(toTournamentDoc({ ...draft, status: 'published', appearance: { teams: { [id]: { image, photo: image } } } }, 1));
  assert.equal(back.appearance?.teams?.[id]?.image, image);
  assert.equal(back.appearance?.teams?.[id]?.photo, image);
});

test('championOf names the bracket winner with the final score and the game theme', () => {
  let bracket: BracketDraft = createBracketFromTeams({
    title: 'MLBB Cup', gameName: 'Mobile Legends: Bang Bang', format: 'Single Elimination', matchFormat: 'Bo3',
    teams: [{ name: 'CCS Codebreakers', college: 'CCS', seed: 1 }, { name: 'COE Ironclads', college: 'COE', seed: 2 }],
  });
  bracket = { ...bracket, gameId: 'game-mlbb' };
  assert.equal(championOf(bracket), null);
  const final = bracket.matches.find(m => m.team1 && m.team2 && !m.team1.isBye && !m.team2.isBye)!;
  bracket = { ...bracket, matches: updateMatchAndAdvance(bracket.matches, scoredMatch(final, 3, 1)) };
  const champ = championOf(bracket)!;
  assert.equal(champ.name, 'CCS Codebreakers');
  assert.equal(champ.collegeCode, 'CCS');
  assert.equal(champ.game, 'mlbb');
  assert.match(champ.detail, /Beat COE Ironclads 3–1/);
  assert.equal(champ.runnerUp, 'COE Ironclads');
  assert.equal(champ.theme.art, '/fairplay-mlbb.webp');
});

test('championGame keeps CODM Multiplayer and Battle Royale apart', () => {
  assert.equal(championGame({ gameName: 'Call of Duty: Mobile Multiplayer', gameId: 'game-codm-mp' }), 'codm-mp');
  assert.equal(championGame({ gameName: 'Call of Duty: Mobile Battle Royale', gameId: 'game-codm-br' }), 'codm-br');
  assert.equal(championGame({ gameName: 'Dota 2', gameId: 'game-dota2' }), 'dota2');
});
