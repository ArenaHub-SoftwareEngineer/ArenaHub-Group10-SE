import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHall, cleanHallRecord, hallChampion, hallProblem, hallYears, yearOf, HALL_SAMPLE_PHOTO } from '../src/lib/hallOfFame';
import { createBracketFromTeams, updateMatchAndAdvance } from '../src/lib/bracketUtils';
import { scoredMatch } from '../src/lib/liveResults';
import type { BracketDraft } from '../src/lib/types';

function finishedMlbb(season: string, winner = 'CCS Codebreakers'): BracketDraft {
  let bracket: BracketDraft = createBracketFromTeams({
    title: 'MLBB Cup', gameName: 'Mobile Legends: Bang Bang', format: 'Single Elimination', matchFormat: 'Bo3',
    teams: [{ name: winner, college: 'CCS', seed: 1 }, { name: 'COE Ironclads', college: 'COE', seed: 2 }],
  });
  bracket = { ...bracket, gameId: 'game-mlbb', season };
  const final = bracket.matches.find(m => m.team1 && m.team2 && !m.team1.isBye && !m.team2.isBye)!;
  return { ...bracket, matches: updateMatchAndAdvance(bracket.matches, scoredMatch(final, 3, 1)) };
}

test('a finished bracket fills its year and game in the hall', () => {
  const hall = buildHall([], [finishedMlbb('Palaro 2026')], { CCS: 'data:image/webp;base64,AAAA' });
  assert.equal(hall.length, 1);
  assert.equal(hall[0].id, '2026_mlbb');
  assert.equal(hall[0].source, 'bracket');
  assert.equal(hall[0].teamName, 'CCS Codebreakers');
  assert.equal(hall[0].runnerUp, 'COE Ironclads');
});

test('a typed record replaces the bracket champion for the same year and game', () => {
  const hall = buildHall([{ year: 2026, game: 'mlbb', teamName: 'CCS Phoenix', collegeCode: 'ccs' }], [finishedMlbb('Palaro 2026')]);
  assert.equal(hall.length, 1);
  assert.equal(hall[0].source, 'record');
  assert.equal(hall[0].teamName, 'CCS Phoenix');
  assert.equal(hall[0].collegeCode, 'CCS');
});

test('records are sorted newest year first, then MLBB, CODM MP, CODM BR, Dota 2', () => {
  const hall = buildHall([
    { year: 2025, game: 'dota2', teamName: 'Ancients' },
    { year: 2025, game: 'mlbb', teamName: 'Lords' },
    { year: 2026, game: 'codm-br', teamName: 'Dropzone' },
  ], []);
  assert.deepEqual(hall.map(entry => entry.id), ['2026_codm-br', '2025_mlbb', '2025_dota2']);
});

test('years: this year and last year are always offered, plus every year on record', () => {
  const now = new Date('2026-12-01T00:00:00');
  assert.deepEqual(hallYears([], now), [2026, 2025]);
  assert.deepEqual(hallYears([{ year: 2022 }, { year: 2025 }], now), [2026, 2025, 2022]);
});

test('yearOf reads the season label, else the date the bracket was made', () => {
  assert.equal(yearOf({ season: 'Palaro 2025', createdAt: '1/1/2026' }), 2025);
  assert.equal(yearOf({ season: '', createdAt: '3/14/2026' }), 2026);
});

test('hallProblem checks the year, game, name lengths and picture', () => {
  const now = new Date('2026-12-01T00:00:00');
  assert.equal(hallProblem({ year: 2025, game: 'mlbb', teamName: 'Lords' }, now), '');
  assert.match(hallProblem({ year: 1999, game: 'mlbb', teamName: 'Lords' }, now), /year/);
  assert.match(hallProblem({ year: 2025, teamName: 'Lords' }, now), /game/);
  assert.match(hallProblem({ year: 2025, game: 'mlbb', teamName: ' ' }, now), /name/);
  assert.match(hallProblem({ year: 2025, game: 'mlbb', teamName: 'Lords', photo: 'https://example.com/a.png' }, now), /picture/);
});

test('cleanHallRecord trims and drops empty optional fields', () => {
  assert.deepEqual(cleanHallRecord({ year: 2025, game: 'mlbb', teamName: '  Lords ', collegeCode: ' ccs', runnerUp: '', detail: '  ' }),
    { year: 2025, game: 'mlbb', teamName: 'Lords', collegeCode: 'CCS' });
});

test('an empty slot plays as a sample with the placeholder picture', () => {
  const sample = hallChampion(undefined, 2025, 'dota2');
  assert.equal(sample.sample, true);
  assert.equal(sample.photo, HALL_SAMPLE_PHOTO.dota2);
  const [entry] = buildHall([{ year: 2025, game: 'dota2', teamName: 'Ancients', photo: 'data:image/webp;base64,AAAA' }], []);
  const real = hallChampion(entry, 2025, 'dota2');
  assert.equal(real.sample, false);
  assert.equal(real.name, 'Ancients');
});
