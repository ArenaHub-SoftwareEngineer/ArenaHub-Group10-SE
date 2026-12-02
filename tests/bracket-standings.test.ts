import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBracketFromTeams, updateMatchAndAdvance } from '../src/lib/bracketUtils';
import { canScoreMatch, scoredMatch, winnerScores } from '../src/lib/liveResults';
import { bracketStandings, ordinal } from '../src/lib/bracketStandings';
import type { Match } from '../src/lib/types';

const NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'];
const draft = (format: string, count: number, size = count) => createBracketFromTeams({
  title: 'Cup', gameName: 'Dota 2', format, matchFormat: 'Bo3', explicitBracketSize: size,
  teams: NAMES.slice(0, count).map((name, index) => ({ name, seed: index + 1 })),
});

/** Plays every scorable match, team 1 always winning, the way an organizer saves results on the live board. */
function playAll(matches: Match[], limit = 200) {
  let current = matches;
  for (let i = 0; i < limit; i++) {
    const next = current.find(match => match.status !== 'completed' && !match.inactive && canScoreMatch(match));
    if (!next) break;
    current = updateMatchAndAdvance(current, scoredMatch(next, ...winnerScores(next, 1)));
  }
  return current;
}

test('every team in the bracket is listed before anyone plays', () => {
  const table = bracketStandings(draft('Single Elimination', 8).matches);
  assert.equal(table.rows.length, 8);
  assert.equal(table.played, 0);
  assert.ok(table.rows.every(row => row.state === 'alive' && row.wins === 0 && row.placeLabel === ''));
  assert.ok(table.rows.every(row => row.next));
});

test('a saved score moves the standings at once: the loser is out, the winner leads', () => {
  const start = draft('Single Elimination', 8).matches;
  const first = start.find(match => match.round === 1 && canScoreMatch(match))!;
  const after = updateMatchAndAdvance(start, scoredMatch(first, 2, 0));
  const table = bracketStandings(after);
  assert.notEqual(table.signature, bracketStandings(start).signature);
  assert.equal(table.rows[0].team.id, first.team1!.id);
  assert.equal(table.rows[0].wins, 1);
  const loser = table.rows.find(row => row.team.id === first.team2!.id)!;
  assert.equal(loser.state, 'out');
  assert.equal(loser.placeLabel, '8th');
  assert.equal(table.rows.at(-1)!.team.id, loser.team.id);
});

test('a finished single elimination gives Champion, Runner-up and shared places by round', () => {
  const table = bracketStandings(playAll(draft('Single Elimination', 8).matches));
  assert.equal(table.played, table.total);
  assert.equal(table.rows[0].placeLabel, 'Champion');
  assert.equal(table.rows[0].state, 'champion');
  assert.equal(table.champion?.id, table.rows[0].team.id);
  assert.equal(table.rows[1].placeLabel, 'Runner-up');
  assert.deepEqual(table.rows.slice(2, 4).map(row => row.placeLabel), ['3rd–4th', '3rd–4th']);
  assert.deepEqual(table.rows.slice(4).map(row => row.placeLabel), ['5th–8th', '5th–8th', '5th–8th', '5th–8th']);
});

test('in double elimination one loss drops a team to the lower bracket instead of knocking it out', () => {
  const start = draft('Double Elimination', 8).matches;
  const first = start.find(match => match.round === 1 && match.bracketType === 'upper' && canScoreMatch(match))!;
  const after = updateMatchAndAdvance(start, scoredMatch(first, 2, 1));
  const loser = bracketStandings(after).rows.find(row => row.team.id === first.team2!.id)!;
  assert.equal(loser.state, 'alive');
  assert.equal(loser.losses, 1);
  const done = bracketStandings(playAll(start, 400));
  assert.equal(done.rows.length, 8);
  assert.equal(done.rows[0].placeLabel, 'Champion');
  assert.equal(done.rows.filter(row => row.state === 'out').length, 7);
});

test('BYEs are listed apart and never counted as games', () => {
  const matches = draft('Single Elimination', 4).matches;
  const first = matches.find(match => match.round === 1)!;
  const bye = { ...first.team2!, id: 'bye-1', name: 'BYE', isBye: true };
  const withBye = matches.map(match => match.id === first.id ? { ...match, team2: bye, status: 'completed' as const, winnerId: first.team1!.id } : match);
  const table = bracketStandings(withBye);
  assert.equal(table.rows.length, 3);
  assert.equal(table.total, matches.length - 1);
  const lucky = table.rows.find(row => row.team.id === first.team1!.id)!;
  assert.equal(lucky.byes, 1);
  assert.equal(lucky.wins, 0);
  assert.equal(lucky.gameWins, 0);
});

test('round robin ranks by series wins and crowns the leader only when every match is played', () => {
  const start = draft('Round Robin', 4).matches;
  assert.equal(bracketStandings(start).elimination, false);
  assert.ok(bracketStandings(start).rows.every(row => row.state !== 'out'));
  const table = bracketStandings(playAll(start));
  assert.equal(table.rows[0].placeLabel, 'Champion');
  assert.ok(table.rows[0].wins >= table.rows[1].wins);
});

test('ordinal suffixes', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
});
