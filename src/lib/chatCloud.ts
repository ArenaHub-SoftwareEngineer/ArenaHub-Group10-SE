// Arena AI chats in the account: users/{uid}/aiChats/{chat id}, readable only by their owner (not by staff).
import { collection, deleteDoc, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from './firebase';
import { browserHistoryStorage, parseThread, type ChatHistory, type ChatThread, type RetentionDays } from './chatHistory';
import { addDeletes, canonical, mergeThreads, parseSync, reconcile, syncKey, threadExpired, threadHash, type SyncState } from './chatSync';

const LISTED = 50;
/** Firestore documents stop at 1 MiB; a chat this long stays on its device. */
const MAX_BYTES = 700_000;
export type SyncStatus = 'off' | 'connecting' | 'synced' | 'saving' | 'offline' | 'too-long';

const chats = (uid: string) => collection(db, 'users', uid, 'aiChats');
const settingsDoc = (uid: string) => doc(db, 'users', uid, 'aiChatSettings', 'main');
function fromDoc(id: string, data: Record<string, unknown>): ChatThread | null {
  try { return parseThread({ id, title: data.title, createdAt: data.createdAt, updatedAt: data.updatedAt, messages: JSON.parse(String(data.messages)) }, Date.now()); } catch { return null; }
}

export interface ChatSyncHost {
  read(): ChatHistory;
  /** An answer is being written: nothing may replace the chats until it ends. */
  busy(): boolean;
  /** Put the merged list on screen and in this browser. */
  apply(next: ChatHistory): void;
  status(next: SyncStatus): void;
}

export class ChatSync {
  private state: SyncState;
  private remote: ChatThread[] | null = null;
  private oldest: number | null = null;
  private settings: { days: RetentionDays | null } | null = null;
  private stops: (() => void)[] = [];
  private timer = 0;
  private busy = false;
  private again = false;
  private closed = false;
  constructor(private readonly uid: string, private readonly host: ChatSyncHost) {
    let raw: string | null = null;
    try { raw = browserHistoryStorage.getItem(syncKey(uid)); } catch { /* nothing remembered */ }
    this.state = parseSync(raw);
  }

  start() {
    if (!isFirebaseConfigured || auth.currentUser?.uid !== this.uid) { this.host.status('off'); return; }
    this.host.status('connecting');
    const failed = () => { this.remote = null; if (!this.closed) this.host.status('offline'); };
    this.stops.push(onSnapshot(query(chats(this.uid), orderBy('updatedAt', 'desc'), limit(LISTED)), { includeMetadataChanges: true }, snap => {
      // A cached or half-sent list is not proof that a chat was deleted.
      if (snap.metadata.fromCache) { this.remote = null; this.host.status('offline'); return; }
      if (snap.metadata.hasPendingWrites) return;
      const parsed = snap.docs.map(d => fromDoc(d.id, d.data()));
      // A chat this version cannot read is left alone: it must not look deleted.
      const unreadable = parsed.some(t => !t);
      this.remote = parsed.filter(t => t !== null);
      this.oldest = unreadable ? Infinity : snap.size >= LISTED ? Number(snap.docs[snap.size - 1].data().updatedAt) || 0 : null;
      this.schedule(0);
    }, failed));
    this.stops.push(onSnapshot(settingsDoc(this.uid), snap => {
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
      const days = snap.data()?.retentionDays;
      this.settings = { days: [0, 30, 90, 180].includes(days) ? days : null };
      this.schedule(0);
    }, failed));
  }
  stop() {
    this.closed = true;
    window.clearTimeout(this.timer);
    this.stops.forEach(stop => stop());
  }
  /** The chats on screen changed. */
  changed() { this.schedule(1200); }
  /** The person deleted these chats: they go from the account and every device. */
  deleted(ids: string[]) { this.save(addDeletes(this.state, ids)); this.schedule(0); }
  /** Delete all also removes older chats that this device never listed. */
  async deleteEverything() {
    this.deleted(this.host.read().threads.map(t => t.id));
    const all = await getDocs(chats(this.uid));
    this.deleted(all.docs.map(d => d.id));
    await Promise.all(all.docs.map(d => deleteDoc(d.ref)));
  }
  get active() { return this.stops.length > 0 && !this.closed; }

  private save(next: SyncState) {
    this.state = next;
    try { browserHistoryStorage.setItem(syncKey(this.uid), JSON.stringify(next)); } catch { /* the next visit compares again */ }
  }
  private schedule(ms: number) {
    if (this.closed) return;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.run(), ms);
  }
  private async run() {
    if (this.busy) { this.again = true; return; }
    if (!this.remote || !this.settings || this.closed) return;
    if (this.host.busy()) { this.schedule(1000); return; }
    this.busy = true;
    try {
      await this.syncSettings();
      const plan = reconcile(this.host.read(), this.state, this.remote, this.oldest);
      this.save(plan.state);
      const now = Date.now(), days = plan.history.retentionDays;
      const expired = plan.history.threads.filter(t => threadExpired(t, days, now));
      if (expired.length) plan.history = { ...plan.history, threads: plan.history.threads.filter(t => !expired.includes(t)) };
      this.show(plan.history);
      if (plan.upload.length || plan.remove.length) this.host.status('saving');
      for (const id of plan.remove) await deleteDoc(doc(chats(this.uid), id));
      let tooLong = false;
      for (const id of plan.upload) if (!expired.some(t => t.id === id) && !await this.upload(id)) tooLong = true;
      if (expired.length) await this.purge(expired, days);
      if (!this.closed) this.host.status(tooLong ? 'too-long' : 'synced');
    } catch { if (!this.closed) { this.host.status('offline'); this.schedule(15_000); } }
    finally { this.busy = false; if (this.again) { this.again = false; this.schedule(0); } }
  }
  private show(next: ChatHistory) {
    const current = this.host.read();
    const key = (h: ChatHistory) => JSON.stringify([h.threads.map(t => [t.id, threadHash(t)]).sort(), h.activeThreadId]);
    if (!this.closed && key(next) !== key(current)) this.host.apply(next);
  }
  private async syncSettings() {
    const local = this.host.read().retentionDays, remote = this.settings!.days;
    const changedHere = this.state.settings !== null && local !== this.state.settings;
    if (remote !== null && !changedHere) { if (remote !== local) this.host.apply({ ...this.host.read(), retentionDays: remote }); this.save({ ...this.state, settings: remote }); }
    else if (remote !== local || remote === null) { await setDoc(settingsDoc(this.uid), { retentionDays: local, seenAt: serverTimestamp() }); this.settings = { days: local }; this.save({ ...this.state, settings: local }); }
    else this.save({ ...this.state, settings: local });
  }
  /** False when the chat is too long to store. A transaction, so a delete on another device cannot be undone here. */
  private async upload(id: string): Promise<boolean> {
    const local = this.host.read().threads.find(t => t.id === id);
    const clean = local && canonical(local);
    if (!clean || this.state.deletes.includes(id)) return true;
    const known = this.state.base[id], ref = doc(chats(this.uid), id);
    const result = await runTransaction(db, async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists() && known) return 'gone' as const;
      const there = snap.exists() ? fromDoc(id, snap.data()) : null;
      if (snap.exists() && !there) return 'skip' as const;
      const next = there ? canonical(mergeThreads(clean, there, known?.title))! : clean;
      const messages = JSON.stringify(next.messages);
      if (new TextEncoder().encode(messages).length > MAX_BYTES) return 'long' as const;
      tx.set(ref, { title: next.title.slice(0, 100) || 'Chat', createdAt: next.createdAt, updatedAt: next.updatedAt, messages, savedAt: serverTimestamp() });
      return { ...next, title: next.title.slice(0, 100) || 'Chat' };
    });
    if (result === 'gone') {
      this.save(addDeletes(this.state, [id]));
      const now = this.host.read();
      this.show({ ...now, threads: now.threads.filter(t => t.id !== id), activeThreadId: now.activeThreadId === id ? null : now.activeThreadId });
    } else if (result === 'long') return false;
    else if (result !== 'skip' && !this.state.deletes.includes(id)) this.save({ ...this.state, base: { ...this.state.base, [id]: { hash: threadHash(result), title: result.title } } });
    return true;
  }
  /** Auto-delete in the account goes by the server's clock: a device with a wrong date must not erase anyone's chats. */
  private async purge(expired: ChatThread[], days: RetentionDays) {
    const listed = expired.filter(t => this.remote?.some(r => r.id === t.id));
    if (!listed.length) return;
    await setDoc(settingsDoc(this.uid), { retentionDays: days, seenAt: serverTimestamp() });
    const seen = (await getDoc(settingsDoc(this.uid))).data()?.seenAt;
    if (!(seen instanceof Timestamp)) return;
    const really = listed.filter(t => threadExpired(t, days, seen.toMillis())).map(t => t.id);
    this.save(addDeletes(this.state, really));
    for (const id of really) await deleteDoc(doc(chats(this.uid), id));
  }
}
