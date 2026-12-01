import test from 'node:test';
import assert from 'node:assert/strict';
import { groupThreads } from '../src/lib/chatGroups';
import type { ChatThread } from '../src/lib/chatHistory';

test('saved chats are grouped by the last time they were used', () => {
  const now = new Date(2026, 10, 30, 0, 30).getTime();
  const at = (id: string, day: number, hour: number): ChatThread => ({ id, title: id, messages: [], createdAt: 0, updatedAt: new Date(2026, 10, day, hour).getTime() });
  const groups = groupThreads([at('old', 10, 9), at('late', 29, 23), at('now', 30, 0), at('week', 24, 9), at('early', 29, 1)], now);
  assert.deepEqual(groups.map(g => [g.label, g.threads.map(t => t.id)]), [['Today', ['now']], ['Yesterday', ['late', 'early']], ['Last 7 days', ['week']], ['Older', ['old']]]);
  assert.deepEqual(groupThreads([], now), []);
});
