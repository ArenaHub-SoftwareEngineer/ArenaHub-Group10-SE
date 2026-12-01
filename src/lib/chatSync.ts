// How one browser's Arena AI chats and the account's chats in the cloud become one list. No Firebase here: chatCloud.ts
// moves the data, this file decides. The rules, in order:
//  1. Only a delete someone asked for removes a chat everywhere. A chat that is merely missing here comes back.
//  2. A deleted chat stays deleted, even on a device that still has it or was changing it offline.
//  3. Two devices that added to the same chat keep both sets of messages.
import { DAY_MS, parseThread, type ChatHistory, type ChatMessage, type ChatThread, type RetentionDays } from './chatHistory';

/** What this browser knows about the cloud: the version of each chat both sides last agreed on, and deleted ids. */
export interface SyncState { base: Record<string, { hash: string; title: string }>; deletes: string[]; settings: RetentionDays | null }
export const emptySync = (): SyncState => ({ base: {}, deletes: [], settings: null });
export const syncKey = (uid: string) => `arenahub_chat_sync_v1_${uid}`;
const MAX_TOMBSTONES = 2000;
export const addDeletes = (state: SyncState, ids: string[]): SyncState => ({ ...state, deletes: [...new Set([...state.deletes, ...ids])].slice(-MAX_TOMBSTONES),
  base: Object.fromEntries(Object.entries(state.base).filter(([id]) => !ids.includes(id))) });

export function parseSync(raw: string | null): SyncState {
  try {
    const value = JSON.parse(raw || 'null');
    if (!value || typeof value !== 'object' || typeof value.base !== 'object' || !value.base || !Array.isArray(value.deletes)) return emptySync();
    const base = Object.fromEntries(Object.entries(value.base as Record<string, any>).filter(([, b]) => typeof b?.hash === 'string' && typeof b?.title === 'string'));
    return { base, deletes: value.deletes.filter((id: unknown) => typeof id === 'string'), settings: [0, 30, 90, 180].includes(value.settings) ? value.settings : null };
  } catch { return emptySync(); }
}

/** The saved form of a chat. Both sides compare this, so fields that are not saved never look like a change. */
export const canonical = (thread: ChatThread) => parseThread(JSON.parse(JSON.stringify(thread)), 0);
export function threadHash(thread: ChatThread): string {
  const { id, title, messages } = canonical(thread) || thread;
  const text = JSON.stringify([id, title, messages]);
  let a = 0x811c9dc5, b = 0x1b873593;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b) ^ (b >>> 13); }
  return `${text.length.toString(36)}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}
const agreed = (thread: ChatThread) => ({ hash: threadHash(thread), title: thread.title });
const isWriting = (thread: ChatThread) => thread.messages.some(m => m.status === 'writing');
const lastMessage = (messages: ChatMessage[], fallback: number) => messages.reduce((latest, m) => Math.max(latest, m.timestamp), 0) || fallback;
export const threadExpired = (thread: ChatThread, days: RetentionDays, now: number) => days > 0 && now - lastMessage(thread.messages, thread.updatedAt) >= days * DAY_MS;

/** Both sides changed: keep every message. This browser wins a message both have, and a title it changed. */
export function mergeThreads(local: ChatThread, remote: ChatThread, baseTitle?: string): ChatThread {
  const messages = new Map(remote.messages.map(m => [m.id, m]));
  for (const message of local.messages) {
    const other = messages.get(message.id);
    // An answer that was cut short here must not replace the finished one from another device.
    if (other && other.status === 'complete' && message.status !== 'complete') continue;
    messages.set(message.id, { ...message, ...(message.rating || !other?.rating ? {} : { rating: other.rating }) });
  }
  // Same-time messages (a question and its answer) keep the order they were written in.
  const order = new Map([...remote.messages, ...local.messages].map((m, i) => [m.id, i] as const).reverse());
  const list = [...messages.values()].sort((a, b) => a.timestamp - b.timestamp || order.get(a.id)! - order.get(b.id)!);
  return { ...remote, title: baseTitle !== undefined && local.title === baseTitle ? remote.title : baseTitle === undefined ? remote.title : local.title, messages: list,
    createdAt: Math.min(local.createdAt, remote.createdAt), updatedAt: lastMessage(list, Math.max(local.updatedAt, remote.updatedAt)) };
}

export interface Reconciled { history: ChatHistory; state: SyncState; upload: string[]; remove: string[] }
/**
 * `oldest`: the cloud list is limited to the newest chats. When it was cut, chats older than this may exist without
 * being listed, so their absence proves nothing. null means the list is complete.
 */
export function reconcile(local: ChatHistory, before: SyncState, remote: ChatThread[], oldest: number | null): Reconciled {
  const cloud = new Map(remote.map(t => [t.id, t])), mine = new Map(local.threads.map(t => [t.id, t]));
  let state: SyncState = { ...before, base: { ...before.base } };
  const gone = new Set(state.deletes), upload: string[] = [], remove: string[] = [], threads: ChatThread[] = [];
  for (const id of new Set([...mine.keys(), ...cloud.keys()])) {
    const here = mine.get(id), there = cloud.get(id), base = state.base[id];
    if (gone.has(id)) { if (there) remove.push(id); continue; }
    if (here && isWriting(here)) { threads.push(here); continue; }
    if (here && there) {
      const a = threadHash(here), b = threadHash(there);
      if (a === b) { threads.push(here); state.base[id] = agreed(there); }
      else if (base && a === base.hash) { threads.push(there); state.base[id] = agreed(there); }
      else { const merged = mergeThreads(here, there, base?.title); threads.push(merged); state.base[id] = agreed(there); if (threadHash(merged) !== b) upload.push(id); }
    } else if (there) { threads.push(there); state.base[id] = agreed(there); }
    else if (here) {
      const listed = oldest === null || lastMessage(here.messages, here.updatedAt) >= oldest;
      if (base && listed) state = addDeletes(state, [id]);
      else { threads.push(here); if (!base || threadHash(here) !== base.hash) upload.push(id); }
    }
  }
  threads.sort((a, b) => b.updatedAt - a.updatedAt);
  return { history: { ...local, threads, activeThreadId: threads.some(t => t.id === local.activeThreadId) ? local.activeThreadId : null }, state, upload, remove };
}
