import test from 'node:test';
import assert from 'node:assert/strict';
import { intentBlocks, mergeBlocks, trimForViews } from '../src/lib/aiIntent.ts';
import { parseBlocks } from '../src/lib/aiBlocks.ts';

const event = (id: string, title: string, gameId: string, gameName: string) => ({ id, title, gameId, gameName, format: 'Single elimination', matches: [] } as any);
const events = [event('b1', 'Campus Week: MLBB', 'game-mlbb', 'Mobile Legends: Bang Bang'), event('b2', 'Campus Week: Dota 2', 'game-dota2', 'Dota 2')];
const now = new Date('2026-12-02T05:00:00Z');
const views = (q: string, previous?: string) => intentBlocks(q, events, { now, previous });

test('a question about a bracket, schedule or standings gets the live view of it', () => {
  assert.deepEqual(views('show me the mlbb bracket'), [{ kind: 'bracket', title: 'Campus Week: MLBB · Single elimination', bracketId: 'b1' }]);
  assert.deepEqual(views('What is on the schedule today?'), [{ kind: 'schedule', title: 'Schedule for 2026-12-02', date: '2026-12-02' }]);
  assert.deepEqual(views('ipakita ang iskedyul bukas')[0], { kind: 'schedule', title: 'Schedule for 2026-12-03', date: '2026-12-03' });
  assert.deepEqual(views('who plays next in dota?'), [{ kind: 'schedule', title: 'Schedule (Manila time)', game: 'dota2' }]);
  assert.deepEqual(views('Show the standings'), [{ kind: 'standings', title: 'Standings' }], 'no tournament named: the view lets the viewer pick');
  assert.equal(views('show it', 'dota 2 bracket')[0].bracketId, 'b2', 'a follow-up borrows the earlier topic');
});

test('explanations and player leaderboards get no live view', () => {
  assert.deepEqual(views('what is double elimination?'), []);
  assert.deepEqual(views('top players by kills'), []);
});

test('views are merged without repeats, and a long match list in text gives way to the live view', () => {
  assert.deepEqual(mergeBlocks([{ kind: 'bracket', title: 'Brackets' }], [{ kind: 'bracket', title: 'MLBB', bracketId: 'b1' }]), [{ kind: 'bracket', title: 'MLBB', bracketId: 'b1' }]);
  const text = 'The bracket has 8 teams.\n- a\n- b\n- c\n- d\n- e\n3 more matches on the Brackets page.';
  assert.match(trimForViews(text, [{ kind: 'bracket', title: 'x', bracketId: 'b1' }]), /^The bracket has 8 teams\.\n\nEvery match is in the live view below/);
  assert.equal(trimForViews(text, []), text);
});

test('saved views keep only ids and filters', () => {
  assert.deepEqual(parseBlocks([{ kind: 'schedule', title: 'S', game: 'chess', date: 'tomorrow', bracketId: 'b 1' }]), [{ kind: 'schedule', title: 'S' }]);
  assert.deepEqual(parseBlocks([{ kind: 'bracket', title: 'B', bracketId: 'b1', game: 'mlbb', rows: [1] }]), [{ kind: 'bracket', title: 'B', bracketId: 'b1', game: 'mlbb' }]);
});
