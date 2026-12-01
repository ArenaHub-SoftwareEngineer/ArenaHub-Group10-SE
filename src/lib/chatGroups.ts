import type { ChatThread } from './chatHistory';

/** Saved chats by when they were last used, newest first. Empty groups are left out. */
export function groupThreads(threads: ChatThread[], now = Date.now()): { label: string; threads: ChatThread[] }[] {
  const daysAgo = (days: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - days); return d.getTime(); };
  const bounds: [string, number][] = [['Today', daysAgo(0)], ['Yesterday', daysAgo(1)], ['Last 7 days', daysAgo(7)], ['Older', -Infinity]];
  const groups = bounds.map(([label]) => ({ label, threads: [] as ChatThread[] }));
  for (const thread of [...threads].sort((a, b) => b.updatedAt - a.updatedAt)) groups[bounds.findIndex(([, from]) => thread.updatedAt >= from)].threads.push(thread);
  return groups.filter(group => group.threads.length);
}

/** "9:05 PM" for a chat used today, "Nov 24" for an older one. */
export function threadTime(at: number, now = Date.now()) {
  return new Date(at).toDateString() === new Date(now).toDateString()
    ? new Date(at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })
    : new Date(at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
}
