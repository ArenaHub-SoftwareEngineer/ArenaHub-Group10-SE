import test from 'node:test';
import assert from 'node:assert/strict';
import { createBracketFromTeams, updateMatchAndAdvance } from '../src/lib/bracketUtils';
import { buildPlayerHistory, historyOf, newPersonId, studentKey } from '../src/lib/playerHistory';
import { toRosterDoc } from '../src/lib/data/tournamentDocs';
import { rosterProblem, rowsFromRosters, splitRoster, type RosterRow } from '../src/lib/teamRoster';
import type { BracketDraft, Match, Player } from '../src/lib/types';

const SAME = 'p0123456789abcdef012';

function event(id: string, season: string, codes: string[], finish: boolean, personFor: (teamName: string) => string | undefined): BracketDraft {
  const draft = createBracketFromTeams({ title: `${id} cup`, gameName: 'Mobile Legends: Bang Bang', format: 'Single Elimination', matchFormat: 'Bo3', finalMatchFormat: 'Bo3',
    teams: codes.map((code, i) => ({ name: `${code} ${id}`, college: code, seed: i + 1 })) });
  const player = (teamName: string): Player => ({ id: `${teamName}-1`, name: '', ign: `${teamName.split(' ')[0]}Ace`, role: 'Jungler', collegeId: '', isVerified: true, ...(personFor(teamName) ? { personId: personFor(teamName) } : {}) });
  let matches: Match[] = draft.matches.map(m => ({ ...m,
    team1: m.team1 && !m.team1.isBye ? { ...m.team1, players: [player(m.team1.name)] } : m.team1,
    team2: m.team2 && !m.team2.isBye ? { ...m.team2, players: [player(m.team2.name)] } : m.team2 }));
  for (let i = 0; finish && i < 10; i++) {
    const next = matches.find(m => m.status !== 'completed' && m.team1 && m.team2 && !m.team1.isBye && !m.team2.isBye);
    if (!next) break;
    matches = updateMatchAndAdvance(matches, { ...next, score: { team1Score: 2, team2Score: 0 }, status: 'completed', winnerId: next.team1!.id });
  }
  return { ...draft, id, gameId: 'game-mlbb', matches, season, status: 'published' };
}

test('student IDs become a lowercase key; anything else is refused', () => {
  assert.equal(studentKey(' 2021-01234 '), '2021-01234');
  assert.equal(studentKey('AB 2021 9'), 'ab20219');
  assert.equal(studentKey('2021/01234'), '');
  assert.equal(studentKey(''), '');
});

test('public history ids are random and match the rules pattern', () => {
  const a = newPersonId(), b = newPersonId();
  assert.match(a, /^p[0-9a-f]{19}$/);
  assert.notEqual(a, b);
});

test('one student is followed across seasons with each result', () => {
  // 2025: CCS wins with the linked player. 2026 (current, unfinished): the same student now plays for COE.
  const past = event('mlbb-2025', 'Palaro 2025', ['CCS', 'COE'], true, name => name.startsWith('CCS') ? SAME : undefined);
  const now = event('mlbb-2026', 'Palaro 2026', ['COE', 'CN'], false, name => name.startsWith('COE') ? SAME : undefined);
  const history = buildPlayerHistory([past, now], new Set([now.id]));
  const entries = historyOf(history, { personId: SAME });
  assert.deepEqual(entries.map(e => [e.season, e.teamName, e.result, e.current]), [
    ['Palaro 2026', 'COE mlbb-2026', 'played', true],
    ['Palaro 2025', 'CCS mlbb-2025', 'champion', false],
  ]);
  assert.deepEqual(historyOf(history, {}), [], 'unlinked players have no history');
});

test('saving keeps the history id public and the student ID private', () => {
  const rows: RosterRow[] = [
    { id: 'a', fullName: 'Ana Cruz', ign: 'Ana', role: 'Jungler', schoolEmail: '', studentId: '2021-01234', personId: SAME },
    { id: 'b', fullName: 'Ben Reyes', ign: 'Ben', role: 'Roamer', schoolEmail: '', personId: 'p999' },
  ];
  const { publicPlayers, privatePlayers } = splitRoster(rows);
  assert.equal(publicPlayers[0].personId, SAME);
  assert.equal(publicPlayers[1].personId, undefined, 'no student ID, no link');
  assert.doesNotMatch(JSON.stringify(publicPlayers), /2021-01234|Ana Cruz/);
  assert.equal(privatePlayers[0].studentId, '2021-01234');
  assert.equal(rowsFromRosters(publicPlayers, privatePlayers)[0].personId, SAME);
});

test('published roster documents carry the history id but never the student ID', () => {
  const bracket = event('x', 'Palaro 2026', ['CCS', 'COE'], false, () => SAME);
  bracket.matches = bracket.matches.map(m => ({ ...m, team1: m.team1 && { ...m.team1, players: m.team1.players.map(p => ({ ...p, studentId: '2021-01234' })) } }));
  const doc = JSON.stringify(toRosterDoc(bracket));
  assert.match(doc, new RegExp(SAME));
  assert.doesNotMatch(doc, /2021-01234/);
});

test('roster checks reject a bad or repeated student ID', () => {
  const row = (id: string, studentId: string): RosterRow => ({ id, fullName: `Name ${id}`, ign: `ign${id}`, role: 'Jungler', schoolEmail: '', studentId });
  const game = { gameName: 'Mobile Legends: Bang Bang', gameId: 'game-mlbb' };
  assert.match(rosterProblem([row('1', '2021/1')], game), /student ID/);
  assert.match(rosterProblem([row('1', '2021-1'), row('2', ' 2021-1 ')], game), /same student ID/);
  assert.equal(rosterProblem([row('1', '2021-1'), row('2', '')], game), '');
});
