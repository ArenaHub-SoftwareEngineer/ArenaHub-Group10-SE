import test from 'node:test';
import assert from 'node:assert/strict';
import { groupSeasons, seasonOf, suggestedSeason, cleanSeason } from '../src/lib/seasons';
import { fromDocs, toTournamentDoc } from '../src/lib/data/tournamentDocs';
import type { BracketDraft } from '../src/lib/types';

const bracket = (id: string, season?: string, createdAt = '11/29/2026'): BracketDraft => ({
  id, title: `${id} Cup`, gameName: 'Mobile Legends: Bang Bang', gameId: 'game-mlbb', format: 'Single Elimination', teamsCount: 2,
  matchFormat: 'Bo3', seedingRule: '', matches: [], teams: [], rawPrompt: '', createdAt, status: 'published',
  parsedParams: { game: 'Mobile Legends: Bang Bang', format: 'Single Elimination', seeding: '', constraint: 'None', teamsCount: 2, matchFormat: 'Bo3' },
  ...(season !== undefined ? { season } : {}),
});

test('a bracket without a season is filed under the year it was created', () => {
  assert.equal(seasonOf(bracket('a', 'Palaro 2025')), 'Palaro 2025');
  assert.equal(seasonOf(bracket('b', undefined, '3/14/2025')), '2025');
  assert.equal(seasonOf(bracket('c', '   ', '2024-02-01')), '2024');
  assert.equal(seasonOf(bracket('d', undefined, '')), 'Earlier events');
});

test('season labels are trimmed, collapsed and capped', () => {
  assert.equal(cleanSeason('  Palaro   2026 '), 'Palaro 2026');
  assert.equal(cleanSeason('x'.repeat(60)).length, 40);
});

test('the publish form suggests the bracket season, then the newest published one, then this year', () => {
  const now = new Date('2026-11-29T00:00:00Z');
  assert.equal(suggestedSeason(bracket('a', 'Intramurals 2026'), [], now), 'Intramurals 2026');
  assert.equal(suggestedSeason(bracket('a'), [bracket('p', 'Palaro 2026')], now), 'Palaro 2026');
  assert.equal(suggestedSeason(null, [bracket('p')], now), 'Palaro 2026');
});

test('seasons are grouped and listed newest first', () => {
  const seasons = groupSeasons([bracket('a', 'Palaro 2024'), bracket('b', 'Palaro 2025'), bracket('c', 'Palaro 2025'), bracket('d', undefined, '')]);
  assert.deepEqual(seasons.map(season => [season.name, season.events.length]), [['Palaro 2025', 2], ['Palaro 2024', 1], ['Earlier events', 1]]);
});

test('the season survives publishing and loading, and an empty one is left out', () => {
  const doc = toTournamentDoc(bracket('a', ' Palaro 2025 '), 1);
  assert.equal(doc.season, 'Palaro 2025');
  assert.equal(fromDocs(doc).season, 'Palaro 2025');
  assert.equal('season' in toTournamentDoc(bracket('b', ''), 1), false);
});
