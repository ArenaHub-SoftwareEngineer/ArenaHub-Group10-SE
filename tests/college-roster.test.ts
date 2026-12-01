import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collegeRequest, withCollegeRoster } from '../src/lib/collegeRoster';
import { INSTITUTION_COLLEGES } from '../src/lib/colleges';
import { parseBracketPromptLocally, resolveBracketRequest } from '../src/lib/bracketRequest';
import type { BracketDraft } from '../src/lib/types';

const total = INSTITUTION_COLLEGES.length;
const read = (prompt: string) => resolveBracketRequest(prompt, parseBracketPromptLocally(prompt));

test('"the colleges", "all colleges" and "every college" ask for the school roster; "College of" does not', () => {
  assert.deepEqual(collegeRequest(`MLBB bracket for the ${total} colleges`), { all: false, count: total });
  assert.deepEqual(collegeRequest('dota 2 for all colleges'), { all: true, count: null });
  assert.deepEqual(collegeRequest('one team from every college'), { all: true, count: null });
  assert.equal(collegeRequest('MLBB bracket for the College of Engineering, 4 teams: Volts, Gears, Pistons, Rivets'), null);
  assert.equal(collegeRequest('8 teams from different colleges'), null);
});

test('a college prompt becomes a full roster with every college, and the settings still read', () => {
  const filled = withCollegeRoster('dota 2 double elimination for all colleges, bo3', 'Dota 2', []);
  assert.ok('prompt' in filled);
  const result = read(filled.prompt);
  assert.equal(result.kind, 'ready');
  if (result.kind === 'ready') {
    assert.equal(result.request.teams.length, total);
    assert.equal(result.request.matchFormat, 'Bo3');
    assert.equal(result.request.format, 'Double elimination');
    assert.ok(!result.request.defaults.includes('team names'));
    assert.ok(result.request.defaults.includes('title'), 'the request sentence is not used as the title');
  }
});

test('registered team names for the game are used before the college code', () => {
  const code = INSTITUTION_COLLEGES[0].code;
  const team = (name: string, gameId: string) => ({ id: `${gameId}-${code}`, name, collegeId: '', collegeCode: code, gameId, seed: 1, winRate: 0, record: '', players: [] });
  const event = (gameId: string, gameName: string, name: string) => ({ id: gameId, title: gameName, gameId, gameName, rosterTeams: [team(name, gameId)], matches: [] }) as unknown as BracketDraft;
  const events = [event('game-dota2', 'Dota 2', `${code} Ancients`), event('game-mlbb', 'Mobile Legends: Bang Bang', `${code} Codebreakers`)];
  const filled = withCollegeRoster('MLBB bracket for all colleges', 'Mobile Legends: Bang Bang', events);
  assert.ok('prompt' in filled && filled.prompt.includes(`${code} Codebreakers`));
  const other = withCollegeRoster('CODM bracket for all colleges', 'Call of Duty: Mobile Multiplayer', events);
  assert.ok('prompt' in other && other.prompt.includes(`${code} `), 'falls back to a name from another game');
});

test('a count that is not every college asks which colleges play', () => {
  const filled = withCollegeRoster('CODM bracket for 3 colleges', 'Call of Duty: Mobile Multiplayer', []);
  assert.ok('question' in filled && filled.question.includes('Which 3'));
});

test('a team count with no names asks Arena AI for names instead of building "Team 1..N"', async () => {
  const { withGeneratedTeamNames, readTeamNameRequest: naming, offlineTeamNames } = await import('../src/lib/bracketRequest');
  for (const [prompt, count] of [['8 team MLBB single elimination bo3', 8], ['make a dota 2 bracket with 16 teams, double elim', 16], ['CODM tournament for 6 teams with bo3 matches', 6]] as const) {
    const filled = withGeneratedTeamNames(prompt);
    assert.equal(naming(filled)?.count, count, prompt);
    const offline = parseBracketPromptLocally(filled);
    const result = resolveBracketRequest(filled, { ...offline, generatedTeams: offlineTeamNames(count) });
    assert.equal(result.kind, 'ready', prompt);
    if (result.kind === 'ready') {
      assert.equal(result.request.teams.length, count);
      assert.equal(result.request.generatedNames, true);
      assert.ok(!result.request.defaults.includes('team names'));
      assert.ok(result.request.matchFormat === 'Bo3' || prompt.includes('dota'));
    }
  }
  // Names given, a naming request, matchups, Battle Royale or an ask for placeholders are left alone.
  for (const prompt of ['MLBB bracket: Volts, Gears, Pistons, Rivets', 'generate 8 team names for an MLBB bracket', 'MLBB 8 teams, leave the names as placeholders', 'CODM battle royale 12 teams', 'MLBB bracket']) {
    assert.equal(withGeneratedTeamNames(prompt), prompt, prompt);
  }
  const many = offlineTeamNames(256).map(team => team.name.toLowerCase());
  assert.equal(new Set(many).size, 256, 'offline names are unique up to the bracket limit');
});
