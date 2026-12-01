import test from 'node:test';
import assert from 'node:assert/strict';
import { addDeletes, emptySync, mergeThreads, parseSync, reconcile, threadExpired, threadHash, type SyncState } from '../src/lib/chatSync';
import { emptyHistory, type ChatHistory, type ChatMessage, type ChatThread } from '../src/lib/chatHistory';

const msg = (id: string, timestamp: number, over: Partial<ChatMessage> = {}): ChatMessage => ({ id, sender: 'user', text: id, timestamp, status: 'complete', ...over });
const chat = (id: string, messages: ChatMessage[], title = id): ChatThread => ({ id, title, messages, createdAt: 1, updatedAt: Math.max(...messages.map(m => m.timestamp)) });
const history = (...threads: ChatThread[]): ChatHistory => ({ ...emptyHistory(), threads });
const agreed = (...threads: ChatThread[]): SyncState => ({ ...emptySync(), base: Object.fromEntries(threads.map(t => [t.id, { hash: threadHash(t), title: t.title }])) });
const ids = (h: ChatHistory) => h.threads.map(t => t.id).sort();

test('a first sync keeps both devices’ chats', () => {
  const r = reconcile(history(chat('a', [msg('1', 10)])), emptySync(), [chat('b', [msg('2', 20)])], null);
  assert.deepEqual(ids(r.history), ['a', 'b']); assert.deepEqual(r.upload, ['a']); assert.deepEqual(r.remove, []);
});
test('a cleared browser gets its chats back and deletes nothing', () => {
  const a = chat('a', [msg('1', 10)]);
  for (const state of [emptySync(), agreed(a)]) {
    const r = reconcile(history(), state, [a], null);
    assert.deepEqual(ids(r.history), ['a']); assert.deepEqual(r.remove, []);
  }
});
test('a chat deleted here is removed from the account, and from the other device', () => {
  const a = chat('a', [msg('1', 10)]);
  const here = reconcile(history(), addDeletes(agreed(a), ['a']), [a], null);
  assert.deepEqual(ids(here.history), []); assert.deepEqual(here.remove, ['a']);
  const there = reconcile(history(a), agreed(a), [], null);
  assert.deepEqual(ids(there.history), []); assert.deepEqual(there.upload, []);
  // Even if an old copy turns up again later, it is not uploaded.
  const later = reconcile(history(a), there.state, [], null);
  assert.deepEqual(ids(later.history), []); assert.deepEqual(later.upload, []);
});
test('delete wins over a change made offline on another device', () => {
  const a = chat('a', [msg('1', 10)]);
  const r = reconcile(history(chat('a', [msg('1', 10), msg('2', 20)])), agreed(a), [], null);
  assert.deepEqual(ids(r.history), []); assert.deepEqual(r.upload, []);
});
test('an old chat outside the listed ones is never mistaken for a deleted one', () => {
  const a = chat('a', [msg('1', 10)]), b = chat('b', [msg('2', 500)]);
  const r = reconcile(history(a), agreed(a), [b], 400);
  assert.deepEqual(ids(r.history), ['a', 'b']); assert.deepEqual(r.upload, []);
  assert.deepEqual(ids(reconcile(history(a), agreed(a), [], Infinity).history), ['a']);
});
test('two devices that added to one chat keep both sets of messages', () => {
  const base = chat('a', [msg('1', 10)]);
  const r = reconcile(history(chat('a', [msg('1', 10), msg('2', 30)])), agreed(base), [chat('a', [msg('1', 10), msg('3', 20)])], null);
  assert.deepEqual(r.history.threads[0].messages.map(m => m.id), ['1', '3', '2']); assert.deepEqual(r.upload, ['a']);
});
test('an unchanged device takes the newer version and the newer title without uploading', () => {
  const base = chat('a', [msg('1', 10)]), next = chat('a', [msg('1', 10), msg('2', 20)], 'Renamed');
  const r = reconcile(history(base), agreed(base), [next], null);
  assert.equal(r.history.threads[0].title, 'Renamed'); assert.deepEqual(r.upload, []);
  const own = reconcile(history(chat('a', [msg('1', 10)], 'Mine')), agreed(base), [chat('a', [msg('1', 10), msg('2', 20)])], null);
  assert.equal(own.history.threads[0].title, 'Mine'); assert.equal(own.history.threads[0].messages.length, 2);
});
test('an answer being written is left alone, and a cut-short copy never replaces the finished one', () => {
  const writing = chat('a', [msg('1', 10), msg('2', 10, { sender: 'assistant', status: 'writing', text: 'Hal' })]);
  const r = reconcile(history(writing), emptySync(), [], null);
  assert.equal(r.history.threads[0], writing); assert.deepEqual(r.upload, []);
  const done = chat('a', [msg('1', 10), msg('2', 10, { sender: 'assistant', text: 'Half done, now whole' })]);
  const cut = chat('a', [msg('1', 10), msg('2', 10, { sender: 'assistant', status: 'stopped', text: 'Hal' })]);
  const merged = mergeThreads(cut, done, 'a');
  assert.deepEqual(merged.messages.map(m => [m.id, m.text]), [['1', '1'], ['2', 'Half done, now whole']]);
});
test('syncing again after a sync changes nothing', () => {
  const r = reconcile(history(chat('a', [msg('1', 10)])), emptySync(), [chat('b', [msg('2', 20)])], null);
  const again = reconcile(r.history, { ...r.state, base: { ...r.state.base, ...agreed(chat('a', [msg('1', 10)])).base } }, r.history.threads, null);
  assert.deepEqual([again.upload, again.remove, ids(again.history)], [[], [], ['a', 'b']]);
});
test('expiry follows the last message, and broken saved state starts over safely', () => {
  assert.equal(threadExpired(chat('a', [msg('1', 1)]), 30, 31 * 86_400_000), true);
  assert.equal(threadExpired(chat('a', [msg('1', 1)]), 0, 1e15), false);
  for (const raw of [null, 'nope', '[]', '{"base":null}']) assert.deepEqual(parseSync(raw), emptySync());
});
