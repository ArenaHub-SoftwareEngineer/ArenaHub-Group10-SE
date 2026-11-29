import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlacementEvent, endgameThreshold, placementChampion, POINT_PRESETS, recordGame, type PlacementEvent } from '../src/lib/formats/placement';
import { addSquad, removeSquad, renameTeamInBracket } from '../src/lib/teamEdits';
import { createBracketFromTeams, updateMatchAndAdvance } from '../src/lib/bracketUtils';
import { scoredMatch } from '../src/lib/liveResults';
import { CARD_H, layoutBracket, linkPaths, teamRowY } from '../src/lib/bracketLayout';

const pro = POINT_PRESETS.find(p => p.id === 'standard')!.config;
const squads = ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((name, i) => ({ name, collegeCode: ['CCS', 'COE', 'CN', 'CED'][i] }));
const ids = (e: PlacementEvent) => Object.fromEntries(e.teams.map(t => [t.name, t.id]));
const play = (event: PlacementEvent, index: number, order: string[]) =>
  recordGame(event, event.games[index].id, order.map((name, i) => ({ teamId: ids(event)[name], placement: i + 1, kills: 0 })), 'completed');

test('the pro table is 10, 6, 5, 4, 3, 2, 1, 1 + 1 per elimination', () => {
  assert.deepEqual(pro.pointsTable, [10, 6, 5, 4, 3, 2, 1, 1]);
  assert.equal(pro.killPoints, 1);
});

test('EndGame: the target is the Day 1 leader + 10, then an on-target squad must win a game', () => {
  let event = createPlacementEvent({ title: 'EndGame cup', teams: squads, games: 6, config: { ...pro, matchPointAfter: 2 } }).placement!;
  event = play(event, 0, ['Alpha', 'Bravo', 'Charlie', 'Delta']);
  assert.equal(endgameThreshold(event), null);
  event = play(event, 1, ['Alpha', 'Bravo', 'Charlie', 'Delta']); // Alpha 20 after Day 1
  assert.equal(endgameThreshold(event), 30);
  assert.equal(placementChampion(event), null); // Day 1 wins never decide it
  event = play(event, 2, ['Alpha', 'Bravo', 'Charlie', 'Delta']); // Alpha 30: reached the target in this game
  assert.equal(placementChampion(event), null);
  event = play(event, 3, ['Alpha', 'Bravo', 'Charlie', 'Delta']); // started on 30, won
  const champ = placementChampion(event);
  assert.equal(champ?.teamId, ids(event).Alpha);
  assert.equal(champ?.how, 'endgame');
});

test('match point: if nobody converts by the last game, the most points wins', () => {
  let event = createPlacementEvent({ title: 'Long cup', teams: squads, games: 2, config: { ...pro, matchPoint: 500 } }).placement!;
  event = play(event, 0, ['Bravo', 'Alpha', 'Charlie', 'Delta']);
  event = play(event, 1, ['Bravo', 'Alpha', 'Charlie', 'Delta']);
  assert.equal(placementChampion(event)?.teamId, ids(event).Bravo);
  assert.equal(placementChampion(event)?.how, 'points');
});

test('renaming keeps the team id in every match and refuses a clash', () => {
  let bracket = createBracketFromTeams({ title: 'Cup', gameName: 'Dota 2', format: 'Single Elimination', matchFormat: 'Bo1',
    teams: ['A Team', 'B Team', 'C Team', 'D Team'].map((name, i) => ({ name, college: `C${i}`, seed: i + 1 })) });
  const first = bracket.matches.find(m => m.round === 1)!;
  const id = first.team1!.id;
  bracket = { ...bracket, matches: updateMatchAndAdvance(bracket.matches, scoredMatch(first, 1, 0)) };
  const renamed = renameTeamInBracket(bracket, id, '  New   Name ');
  const named = renamed.matches.flatMap(m => [m.team1, m.team2]).filter(t => t?.id === id);
  assert.ok(named.length >= 2, 'the winner appears in the next round too');
  assert.ok(named.every(t => t!.name === 'New Name'));
  const other = bracket.matches.find(m => m.round === 1 && m.id !== first.id)!.team1!.name;
  assert.throws(() => renameTeamInBracket(bracket, id, other), /already|twice|same|teams/i);
  assert.throws(() => renameTeamInBracket(bracket, id, 'BYE'), /reserved/);
});

test('BR squads can be added up to 25 and removed only without results', () => {
  let draft = createPlacementEvent({ title: 'Lobby', teams: squads, games: 3, config: pro });
  draft = addSquad(draft, { name: 'Echo', collegeCode: 'CL' });
  assert.equal(draft.placement!.teams.length, 5);
  assert.throws(() => addSquad(draft, { name: 'Foxtrot', collegeCode: 'CL' }), /already has a squad/);
  assert.throws(() => addSquad(draft, { name: 'alpha', collegeCode: 'CA' }), /./);
  const echo = draft.placement!.teams.find(t => t.name === 'Echo')!.id;
  const played = { ...draft, placement: play(draft.placement!, 0, ['Echo', 'Alpha', 'Bravo', 'Charlie', 'Delta']) };
  assert.throws(() => removeSquad(played, echo), /already has results/);
  const removed = removeSquad(draft, echo);
  assert.equal(removed.placement!.teams.length, 4);
  assert.equal(removed.teamsCount, 4);
});

test('a won connector leaves from the winner row and enters the row it fills next', () => {
  let bracket = createBracketFromTeams({ title: 'Cup', gameName: 'Dota 2', format: 'Single Elimination', matchFormat: 'Bo1',
    teams: ['A Team', 'B Team', 'C Team', 'D Team'].map((name, i) => ({ name, college: `C${i}`, seed: i + 1 })) });
  const first = bracket.matches.find(m => m.round === 1)!;
  bracket = { ...bracket, matches: updateMatchAndAdvance(bracket.matches, scoredMatch(first, 0, 1)) }; // the bottom team wins
  const links = linkPaths(layoutBracket(bracket.matches), CARD_H);
  const won = links.find(link => link.from.match.id === first.id)!;
  assert.equal(won.advanced, true);
  assert.equal(won.fromY, teamRowY(won.from.y, CARD_H, 2));
  const slot = won.to.match.team1?.id === first.team2!.id ? 1 : 2;
  assert.equal(won.toY, teamRowY(won.to.y, CARD_H, slot));
  const pending = links.find(link => link.from.match.id !== first.id)!;
  assert.equal(pending.advanced, false);
  assert.equal(pending.fromY, teamRowY(pending.from.y, CARD_H, null));
});
