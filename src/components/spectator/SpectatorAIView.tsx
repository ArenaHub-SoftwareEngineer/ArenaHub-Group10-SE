import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUp, ArrowUpRight, Check, ChevronDown, Copy, Download, LoaderCircle, PanelLeft, PanelLeftClose, Pencil, Plus, RotateCcw, Search, Settings2, ThumbsDown, ThumbsUp, Trash2, X } from '../ui/Icons';
import { rateAnswer, type AiRating } from '../../lib/aiFeedback';
import { aiService, AI_MODES, type AskFocus, type Allowance } from '../../lib/ai';
import type { AnswerBlock } from '../../lib/aiBlocks';
import type { AiMode } from '../../lib/chatHistory';
import { AnswerBlocks } from './AnswerBlocks';
import { ThinkingPanel } from './ThinkingPanel';
import { AiModePicker, AllowanceMeter } from './AiModePicker';
import './arenaAi.css';
import { browserHistoryStorage, ChatHistory, ChatMessage, ChatThread, ChatReference, DEFAULT_RETENTION_DAYS, deleteThread, parseReferences, emptyHistory, historyKey, legacyKeys, loadHistory, modelHistory, pruneHistory, RetentionDays, saveHistory } from '../../lib/chatHistory';
import { CleanFormattedText } from '../common/CleanFormattedText';
import { ArenaMind, type MindState } from '../three/ArenaMind';
import { ChatSync, type SyncStatus } from '../../lib/chatCloud';
import { groupThreads, threadTime } from '../../lib/chatGroups';
import { Modal } from '../ui/Modal';
import { ConfirmModal } from '../ui/ConfirmModal';
import { useToast } from '../ui/Toast';
import { Req } from '../ui/Req';
import { History } from '../ui/Icons';

interface SpectatorAIViewProps {
  currentUser?: { id: string; name: string; email: string; role: string; avatarInitials: string; collegeName?: string };
  sidebarOpen?: boolean; onToggleSidebar?: () => void; onOpenBrackets?: () => void;
  /** Opens the bracket or match an answer was checked against. */
  onOpenReference?: (ref: ChatReference) => void;
  /** Opens the full schedule page (for one tournament, when given). Used by the live schedule inside answers. */
  onOpenSchedule?: (bracketId?: string) => void;
  /** What the viewer was looking at before opening Arena AI; questions are answered about it. */
  focus?: AskFocus | null;
  onClearFocus?: () => void;
  /** Extra header controls, such as the staff feedback review. */
  headerActions?: React.ReactNode;
  /** Starter questions for this workspace. */
  suggestions?: string[];
}
const VIEWER_SUGGESTIONS = ['Who plays next?', 'When is our next match?', 'Show the standings', 'Sino nanalo sa MLBB?'];
const RETENTION_CHOICES: Array<{ days: RetentionDays; big: string; unit: string }> = [
  { days: 30, big: '30', unit: 'days' }, { days: 90, big: '90', unit: 'days' }, { days: 180, big: '180', unit: 'days' }, { days: 0, big: 'Never', unit: 'until I delete' },
];
const retentionLabel = (days: RetentionDays) => days ? `Auto-delete after ${days} days` : 'Keep until I delete';
const uid = () => crypto.randomUUID();
const SYNC_LABEL: Record<SyncStatus, string> = { off: '', connecting: 'Connecting to your account…', synced: 'Synced to your account', saving: 'Saving to your account…', offline: 'Offline. Saved on this device', 'too-long': 'One chat is too long to sync' };

export const SpectatorAIView: React.FC<SpectatorAIViewProps> = ({ currentUser, sidebarOpen: controlledSidebar, onToggleSidebar, onOpenBrackets, onOpenReference, onOpenSchedule, focus, onClearFocus, headerActions, suggestions = VIEWER_SUGGESTIONS }) => {
  const userId = currentUser?.id || 'guest';
  const { showToast } = useToast();
  const [initial] = useState(() => {
    try { return { ...loadHistory(browserHistoryStorage, userId), error: '' }; }
    catch { return { data: emptyHistory(), removed: 0, error: 'Saved history could not be opened. Your original data is unchanged. Export it before resetting history.' }; }
  });
  const [data, setData] = useState<ChatHistory>(initial.data);
  const dataRef = useRef(data); dataRef.current = data;
  const canSave = useRef(!initial.error);
  const [storageError, setStorageError] = useState(initial.error);
  const [notice, setNotice] = useState(initial.removed ? `${initial.removed} inactive conversation${initial.removed === 1 ? ' was' : 's were'} removed under your history policy.` : '');
  const [localSidebar, setLocalSidebar] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  const sidebarOpen = controlledSidebar ?? localSidebar;
  const toggleSidebar = () => onToggleSidebar ? onToggleSidebar() : setLocalSidebar(value => !value);
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyFeedback, setPolicyFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const [policyDays, setPolicyDays] = useState<RetentionDays>(data.retentionDays);
  const [toDelete, setToDelete] = useState<ChatThread | 'all' | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  // The chosen mode is a per-browser convenience; the server enforces the allowance whatever is chosen.
  const modeKey = `arenahub_ai_mode_${userId}`;
  const [mode, setModeState] = useState<AiMode>(() => {
    try { const saved = localStorage.getItem(modeKey); return saved === 'quick' || saved === 'deep' ? saved : 'think'; } catch { return 'think'; }
  });
  const setMode = (next: AiMode) => { setModeState(next); try { localStorage.setItem(modeKey, next); } catch { /* not remembered */ } };
  const [allowance, setAllowance] = useState<Allowance | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void aiService.getAllowance(controller.signal).then(value => { if (!controller.signal.aborted) setAllowance(value); });
    return () => controller.abort();
  }, [userId]);
  const request = useRef<{ controller: AbortController; threadId: string; messageId: string } | null>(null);
  const mounted = useRef(true);
  const composer = useRef<HTMLTextAreaElement>(null);
  const historyToggle = useRef<HTMLButtonElement>(null);
  const historyId = useId();
  const end = useRef<HTMLDivElement>(null);
  const active = data.threads.find(thread => thread.id === data.activeThreadId);
  const messages = active?.messages || [];
  const recent = useMemo(() => [...data.threads].sort((a, b) => b.updatedAt - a.updatedAt)[0], [data.threads]);
  const visibleGroups = useMemo(() => groupThreads(data.threads.filter(thread => `${thread.title} ${thread.messages.map(m => m.text).join(' ')}`.toLowerCase().includes(search.trim().toLowerCase()))), [data.threads, search]);

  const persist = (current: ChatHistory) => {
    if (!canSave.current) return;
    try { saveHistory(browserHistoryStorage, userId, current); setStorageError(''); }
    catch { setStorageError('History could not be saved. Older chats have not been removed. Free browser storage or download your chats.'); }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => persist(data), 180);
    return () => window.clearTimeout(timer);
  }, [data, userId]);
  useEffect(() => {
    mounted.current = true;
    const flush = () => { if (canSave.current) { try { saveHistory(browserHistoryStorage, userId, dataRef.current); } catch {} } };
    window.addEventListener('pagehide', flush);
    return () => { mounted.current = false; request.current?.controller.abort(); flush(); window.removeEventListener('pagehide', flush); };
  }, [userId]);
  useEffect(() => {
    const cleanup = () => {
      if (document.visibilityState === 'hidden') return;
      const result = pruneHistory(dataRef.current);
      if (result.removed) { setData(result.data); setNotice(`${result.removed} inactive conversation${result.removed === 1 ? ' was' : 's were'} removed under your history policy.`); }
    };
    const timer = window.setInterval(cleanup, 60_000);
    window.addEventListener('focus', cleanup); document.addEventListener('visibilitychange', cleanup);
    return () => { clearInterval(timer); window.removeEventListener('focus', cleanup); document.removeEventListener('visibilitychange', cleanup); };
  }, []);
  // The account's copy. Chats saved in this browser stay usable while it connects or when it cannot.
  const sync = useRef<ChatSync | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('off');
  useEffect(() => {
    if (userId === 'guest' || !canSave.current) return;
    const engine = new ChatSync(userId, {
      read: () => dataRef.current,
      busy: () => !!request.current,
      // A reply that started while the sync was talking to the server is left alone; the next sync catches up.
      apply: next => { if (request.current) return; dataRef.current = next; setData(next); },
      status: setSyncStatus,
    });
    sync.current = engine;
    engine.start();
    return () => { engine.stop(); sync.current = null; };
  }, [userId]);
  useEffect(() => { if (!loading) sync.current?.changed(); }, [data.threads, data.retentionDays, loading]);

  // Follow the answer as it is written, unless the reader has scrolled up to read something else.
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useEffect(() => { following.current = true; }, [active?.id, messages.length]);
  useEffect(() => { if (following.current) end.current?.scrollIntoView({ behavior: 'auto', block: 'end' }); }, [active?.id, messages.length, loading, messages.at(-1)?.text]);

  // What the 3D shield shows. "Done" glows for a moment after an answer that finished.
  const [finished, setFinished] = useState(false);
  const wasLoading = useRef(false);
  const lastMessage = messages.at(-1);
  useEffect(() => {
    const ended = wasLoading.current && !loading;
    wasLoading.current = loading;
    if (!ended || lastMessage?.status !== 'complete') { setFinished(false); return; }
    setFinished(true);
    const timer = window.setTimeout(() => setFinished(false), 1500);
    return () => window.clearTimeout(timer);
  // Only the end of a reply matters; later edits to the message (a rating) must not replay it.
  }, [loading]);
  const mind: MindState = loading ? (lastMessage?.text ? 'writing' : 'thinking') : finished ? 'done' : input.trim() ? 'typing' : 'idle';

  const updateReply = (threadId: string, messageId: string, update: Partial<ChatMessage>) => {
    if (!mounted.current) return;
    setData(current => ({ ...current, threads: current.threads.map(thread => thread.id === threadId ? { ...thread, updatedAt: Date.now(), messages: thread.messages.map(message => message.id === messageId ? { ...message, ...update } : message) } : thread) }));
  };
  const runReply = async (threadId: string, messageId: string, prompt: string, previous: ChatMessage[]) => {
    const controller = new AbortController(); request.current = { controller, threadId, messageId }; setLoading(true);
    let text = '', thinking = '', firstText: number | undefined;
    const steps: string[] = [], blocks: AnswerBlock[] = [];
    const startedAt = Date.now();
    updateReply(threadId, messageId, { mode, timestamp: startedAt });
    try {
      for await (const chunk of aiService.streamAnswer(prompt, modelHistory(previous), controller.signal, focus, mode)) {
        if (chunk.step) steps.push(chunk.step);
        if (chunk.thinking) thinking += chunk.thinking;
        if (chunk.block) blocks.push(chunk.block);
        text = chunk.replace ? chunk.delta : text + chunk.delta;
        if (text && firstText === undefined) firstText = Date.now() - startedAt;
        const meta = chunk.meta;
        if (meta?.allowance) setAllowance(meta.allowance);
        if (meta?.allowanceUsed) setNotice(`You have used this window’s Arena AI allowance, so the live records answered.${meta.allowance?.resetsAt ? ` A fresh allowance starts at ${new Date(meta.allowance.resetsAt).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}.` : ''}`);
        updateReply(threadId, messageId, {
          text, source: chunk.source, status: chunk.done ? 'complete' : 'writing',
          steps: [...steps], ...(thinking ? { thinking } : {}), blocks: [...blocks],
          // Thinking ends at the first word of the answer; the server's own measurement wins when it sends one.
          ...(meta?.thoughtMs !== undefined ? { thoughtMs: meta.thoughtMs } : firstText !== undefined ? { thoughtMs: firstText } : {}),
          ...(meta?.cached ? { cached: true } : {}), ...(meta?.mode ? { mode: meta.mode } : {}),
          ...(chunk.references?.length ? { references: parseReferences(chunk.references) } : {}),
        });
        if (chunk.done) break;
      }
      if (controller.signal.aborted) throw new Error('stopped');
      updateReply(threadId, messageId, { status: 'complete' });
    } catch {
      // A broken stream keeps what was already written; Retry asks again.
      updateReply(threadId, messageId, { text: text || (controller.signal.aborted ? 'Response stopped. You can try again.' : 'That response could not be completed. Please try again.'), status: controller.signal.aborted ? 'stopped' : 'error' });
    } finally { request.current = null; if (mounted.current) setLoading(false); }
  };
  const send = async (suggestion?: string) => {
    const prompt = (suggestion ?? input).trim();
    if (!prompt || prompt.length > 4000 || request.current) return;
    const now = Date.now(); const threadId = active?.id || uid(); const messageId = uid();
    const userMessage: ChatMessage = { id: uid(), sender: 'user', text: prompt, timestamp: now, status: 'complete' };
    const assistantMessage: ChatMessage = { id: messageId, sender: 'assistant', text: '', timestamp: now, status: 'writing' };
    const previous = active?.messages || [];
    setData(current => ({ ...current, activeThreadId: threadId, threads: active ? current.threads.map(thread => thread.id === threadId ? { ...thread, updatedAt: now, messages: [...thread.messages, userMessage, assistantMessage] } : thread) : [{ id: threadId, title: prompt.slice(0, 70), createdAt: now, updatedAt: now, messages: [userMessage, assistantMessage] }, ...current.threads] }));
    setInput(''); setNotice('');
    await runReply(threadId, messageId, prompt, previous);
  };
  const retry = async (message: ChatMessage) => {
    if (!active || request.current) return;
    const index = active.messages.findIndex(m => m.id === message.id);
    let userIndex = index - 1;
    while (userIndex >= 0 && active.messages[userIndex].sender !== 'user') userIndex--;
    if (userIndex < 0) return;
    updateReply(active.id, message.id, { text: '', status: 'writing', references: undefined, source: undefined, steps: undefined, thinking: undefined, blocks: undefined, thoughtMs: undefined, cached: undefined, rating: undefined });
    await runReply(active.id, message.id, active.messages[userIndex].text, active.messages.slice(0,userIndex));
  };
  const rate = async (message: ChatMessage, rating: AiRating) => {
    if (!active || message.rating) return;
    const index = active.messages.findIndex(m => m.id === message.id);
    const question = [...active.messages.slice(0, index)].reverse().find(m => m.sender === 'user')?.text || '';
    updateReply(active.id, message.id, { rating });
    try {
      await rateAnswer({ messageId: message.id, rating, question, answer: message.text, source: message.source, references: message.references });
      showToast(rating === 'up' ? 'Thanks for the feedback.' : 'Thanks. Tournament staff review answers marked not helpful.', 'success');
    } catch {
      updateReply(active.id, message.id, { rating: undefined });
      showToast('Your rating could not be saved. Try again.', 'error');
    }
  };
  const exportChats = () => {
    const originals: Record<string, string> = {};
    if (!canSave.current) for (const key of [historyKey(userId), ...legacyKeys(userId)]) {
      try { const raw = browserHistoryStorage.getItem(key); if (raw !== null) originals[key] = raw; } catch {}
    }
    const file = new Blob([JSON.stringify({ ...dataRef.current, ...(Object.keys(originals).length ? { unreadableOriginals: originals } : {}) }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'arenahub-conversations.json'; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const openPolicy = () => {
    setPolicyDays(data.retentionDays);
    setPolicyFeedback(null);
    setPolicyOpen(true);
  };
  const pendingPolicy = pruneHistory({ ...data, retentionDays: policyDays });
  const applyPolicy = () => {
    if (loading || !canSave.current) return;
    try {
      saveHistory(browserHistoryStorage, userId, pendingPolicy.data);
    } catch {
      setPolicyFeedback({ text: 'The policy could not be saved to browser storage. Your previous policy is still active.', error: true });
      return;
    }

    sync.current?.deleted(data.threads.filter(t => !pendingPolicy.data.threads.some(kept => kept.id === t.id)).map(t => t.id));
    dataRef.current = pendingPolicy.data;
    setData(pendingPolicy.data);
    setStorageError('');
    const removed = pendingPolicy.removed;
    setPolicyFeedback({
      text: `Saved. ${retentionLabel(policyDays)}.${removed ? ` Removed ${removed} inactive conversation${removed === 1 ? '' : 's'}.` : ''}`,
    });
  };
  const closeHistory = () => {
    toggleSidebar();
    historyToggle.current?.focus();
  };
  const closeMobileHistory = () => {
    if (sidebarOpen && window.matchMedia('(max-width: 767px)').matches) closeHistory();
  };
  const openThread = (id: string) => {
    if (request.current) return;
    setData(current => ({ ...current, activeThreadId: id }));
    setInput('');
    closeMobileHistory();
  };
  const newChat = () => {
    if (request.current) return;
    setData(current => ({ ...current, activeThreadId: null }));
    setInput('');
    setNotice('');
    closeMobileHistory();
    composer.current?.focus();
  };

  return <div className={`arena-chat ${sidebarOpen ? 'has-history' : ''}`} onKeyDown={event => {
    if (event.key === 'Escape' && sidebarOpen && !event.defaultPrevented && !policyOpen && !toDelete && !renameId) closeHistory();
  }}>
    <button ref={historyToggle} type="button" className="chat-history-toggle"
      aria-label={sidebarOpen ? 'Hide chats' : undefined}
      aria-controls={historyId} aria-expanded={sidebarOpen} onClick={toggleSidebar}>
      {sidebarOpen ? <PanelLeftClose size={18} aria-hidden="true" /> : <><PanelLeft size={18} aria-hidden="true" /><span>Chats</span>{data.threads.length > 0 && <> <b>{data.threads.length}</b></>}</>}
    </button>
    {sidebarOpen && <div className="chat-history-scrim" aria-hidden="true" onClick={closeHistory} />}
    <aside id={historyId} className="chat-history" hidden={!sidebarOpen} aria-label="Conversation history">
      <div className="chat-history-heading">Your chats</div>
      <div className="chat-history-tools">
        <button type="button" className="chat-new" disabled={loading} onClick={newChat}><Plus size={17} /> New chat</button>
        <label className="chat-history-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label="Search conversations" placeholder="Search conversations" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
      </div>
      <div className="chat-history-list">
        {visibleGroups.length === 0 && <p className="chat-history-empty">{search ? 'No chats match your search.' : 'Chats you start are kept here. You can delete them anytime.'}</p>}
        {visibleGroups.map(group => <section key={group.label} aria-label={group.label}>
          <h2 className="chat-history-list-heading">{group.label}</h2>
          {group.threads.map(thread => <div key={thread.id} className={`chat-history-row ${thread.id === active?.id ? 'is-active' : ''}`}>
            <button type="button" className="chat-history-select" title={thread.title} aria-current={thread.id === active?.id ? 'true' : undefined} disabled={loading}
              onClick={() => openThread(thread.id)}>
              <span className="chat-history-title">{thread.title}</span><small>{threadTime(thread.updatedAt)}</small>
            </button>
            <button type="button" className="quiet-icon-button chat-delete" disabled={loading} aria-label={`Delete ${thread.title}`} data-tooltip="Delete chat" data-tooltip-align="end" onClick={() => setToDelete(thread)}><Trash2 size={16} /></button>
          </div>)}
        </section>)}
      </div>
      {data.threads.length > 1 && <button type="button" className="chat-history-clear" disabled={loading} onClick={() => setToDelete('all')}><Trash2 size={15} aria-hidden="true" />Delete all chats</button>}
      <button type="button" className="chat-history-policy" onClick={openPolicy}><Settings2 size={16} aria-hidden="true" /><span>Chat history<small>{data.retentionDays ? `Deletes after ${data.retentionDays} quiet days` : 'Kept until you delete'}{syncStatus === 'offline' || syncStatus === 'too-long' ? ` · ${SYNC_LABEL[syncStatus]}` : ''}</small></span></button>
    </aside>
    <section className="chat-conversation" aria-label="Arena AI conversation">
      <header className="chat-header">
        <div>{messages.length > 0 && <ArenaMind state={mind} size="dock" />}<h1 title={active?.title}>{active?.title || 'Arena AI'}</h1></div>
        {headerActions}
        {active && <span className="chat-header-actions"><button type="button" className="quiet-icon-button" disabled={loading} aria-label="New chat" data-tooltip="New chat" data-tooltip-align="end" onClick={newChat}><Plus size={17} /></button><button type="button" className="quiet-icon-button" disabled={loading} aria-label="Rename conversation" data-tooltip="Rename chat" data-tooltip-align="end"
          onClick={() => { setRenameId(active.id); setRenameTitle(active.title); }}><Pencil size={16} /></button><button type="button" className="quiet-icon-button" disabled={loading} aria-label="Delete this conversation" data-tooltip="Delete chat" data-tooltip-align="end" onClick={() => setToDelete(active)}><Trash2 size={16} /></button></span>}
      </header>
      {storageError && <div className="chat-storage-error" role="alert"><span>{storageError}</span><button onClick={exportChats}>Download chats</button></div>}
      {notice && <div className="chat-inline-notice" role="status"><span>{notice}</span><button className="quiet-icon-button" aria-label="Dismiss history notice" data-tooltip="Dismiss" data-tooltip-align="end" onClick={() => setNotice('')}><X size={14} /></button></div>}
      <div ref={scroller} className="chat-scroll" onScroll={() => { const box = scroller.current; if (box) following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80; }} role="log" aria-label="Conversation messages" aria-live="polite" aria-busy={loading}>
        {!messages.length ? <div className="chat-empty">
          <ArenaMind state={mind} size="hero" />
          <h2>{currentUser?.name ? `Hi ${currentUser.name.split(' ')[0]}. What do you want to know?` : 'What do you want to know?'}</h2>
          <div className="chat-suggestions">{suggestions.map(text => <button type="button" key={text} onClick={() => void send(text)}>{text}</button>)}</div>
          {recent && <button type="button" className="chat-continue" onClick={() => openThread(recent.id)}><RotateCcw size={14} aria-hidden="true" /><span>Continue</span><strong>{recent.title}</strong></button>}
        </div> : <div className="chat-messages">{messages.map((message, index) => <article key={message.id} className={`chat-message from-${message.sender}`} aria-label={message.sender === 'user' ? 'You' : 'Arena AI'}>
          {message.sender === 'user' ? <div className="chat-user-text">{message.text}</div> : <div className="chat-assistant-text"><span className="chat-answer-label"><img src="/arenahub-logo.svg" alt="" width={18} height={21} /> Arena AI{message.mode && <span className="chat-mode-tag">{AI_MODES.find(m => m.id === message.mode)?.name}</span>}</span>
            {(message.mode && message.mode !== 'quick') || message.steps?.length || message.thinking
              ? <ThinkingPanel steps={message.steps || []} thinking={message.thinking} working={message.status === 'writing' && !message.text} thoughtMs={message.thoughtMs} startedAt={message.timestamp} /> : null}
            {message.text ? <CleanFormattedText text={message.text} isStreaming={message.status === 'writing'} />
              : message.status === 'writing' && (!message.mode || message.mode === 'quick') ? <span className="chat-writing"><LoaderCircle size={15} className="animate-spin" /> Writing a response…</span> : null}
            {!!message.blocks?.length && <AnswerBlocks blocks={message.blocks} nav={{ onOpenReference: onOpenReference && (ref => onOpenReference({ label: '', ...ref })), onOpenSchedule }} />}
            {message.status !== 'writing' && !!message.references?.length && <details className="chat-references">
              <summary><ChevronDown size={14} aria-hidden="true" className="chat-references-chevron" />Sources ({message.references.length})</summary>
              <p>{message.references.map((ref, i) => <React.Fragment key={`${ref.bracketId}-${ref.matchId}-${i}`}>
                {i > 0 && <span aria-hidden="true"> · </span>}
                {onOpenReference && (ref.bracketId || ref.matchId) ? <button type="button" className="chat-reference" onClick={() => onOpenReference(ref)}>{ref.label}</button> : <span>{ref.label}</span>}
              </React.Fragment>)}</p>
            </details>}
            {message.status !== 'writing' && <div className="chat-response-actions"><button className="quiet-icon-button" aria-label="Copy response" data-tooltip={copied === message.id ? 'Copied' : 'Copy'} onClick={async () => { try { await navigator.clipboard.writeText(message.text); setCopied(message.id); window.setTimeout(() => setCopied(null), 1600); } catch { showToast('Copy is unavailable. Select the response text to copy it.', 'error'); } }}>{copied === message.id ? <Check size={16} /> : <Copy size={16} />}</button>{message.source && message.status === 'complete' && userId !== 'guest' && <>
              <button className={`quiet-icon-button${message.rating === 'up' ? ' is-chosen' : ''}`} disabled={!!message.rating} aria-pressed={message.rating === 'up'} aria-label="Helpful answer" data-tooltip={message.rating ? 'Rated' : 'Helpful'} onClick={() => void rate(message, 'up')}><ThumbsUp size={15} /></button>
              <button className={`quiet-icon-button${message.rating === 'down' ? ' is-chosen' : ''}`} disabled={!!message.rating} aria-pressed={message.rating === 'down'} aria-label="Not helpful answer" data-tooltip={message.rating ? 'Rated' : 'Not helpful: staff see the question and answer'} onClick={() => void rate(message, 'down')}><ThumbsDown size={15} /></button>
            </>}{index === messages.length - 1 && <button className="quiet-icon-button" disabled={loading} aria-label="Retry response" data-tooltip="Retry" onClick={() => void retry(message)}><RotateCcw size={16} /></button>}<small>{message.status === 'stopped' ? 'Stopped' : message.status === 'error' ? 'Response unavailable' : message.source || 'Saved response'}</small>{message.cached && message.status === 'complete' && <span className="chat-reused" title="Someone asked this recently and the records have not changed, so the same answer was reused. It did not use your allowance.">Reused answer</span>}{onOpenBrackets && /bracket/i.test(message.text) && !message.blocks?.some(b => b.kind === 'bracket') && <button className="chat-text-link" onClick={onOpenBrackets}>Open bracket studio <ArrowUpRight size={14} aria-hidden="true" /></button>}</div>}
          </div>}
        </article>)}<div ref={end} /></div>}
      </div>
      <div className="chat-composer-area">{focus && <p className="chat-focus" role="status"><span>Thinking about:</span> <strong>{focus.label}</strong>{onClearFocus && <button type="button" className="quiet-icon-button" aria-label={`Stop asking about ${focus.label}`} data-tooltip="Ask about everything" onClick={onClearFocus}><X size={13} /></button>}</p>}<form className="chat-composer" onSubmit={event => { event.preventDefault(); void send(); }}><textarea ref={composer} className="chat-input" aria-label="Message Arena AI" value={input} maxLength={4000} rows={2} placeholder="Ask Arena anything…" onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} /><footer><div className="chat-composer-tools"><AiModePicker mode={mode} onChange={setMode} allowance={allowance} disabled={loading} /><AllowanceMeter allowance={allowance} /></div>{loading ? <button type="button" className="chat-send is-stop" aria-label="Stop response" data-tooltip="Stop response" data-tooltip-align="end" onClick={() => request.current?.controller.abort()}><span /></button> : <button className="chat-send" type="submit" disabled={!input.trim()} aria-label="Send message" data-tooltip="Send message" data-tooltip-align="end"><ArrowUp size={18} /></button>}</footer></form><p className="chat-footnote">Answers come from the published records. English or Filipino.</p></div>
    </section>
    <Modal icon={<History size={22} />} open={policyOpen} title="Chat history" description="Saved to your account and synced to every device you sign in to. Only you can read it; staff cannot." onClose={() => setPolicyOpen(false)} className="history-dialog">
      <form className="history-form" onSubmit={event => { event.preventDefault(); applyPolicy(); }}>
        <p className="history-stats"><span><b>{data.threads.length}</b> chat{data.threads.length === 1 ? '' : 's'} saved</span>{SYNC_LABEL[syncStatus] && <span className={`history-sync is-${syncStatus}`}>{SYNC_LABEL[syncStatus]}</span>}</p>
        <fieldset className="history-keep">
          <legend>Delete a chat when it has had no new message for</legend>
          <div className="history-keep-options" role="radiogroup" aria-label="History retention">
            {RETENTION_CHOICES.map(choice => <label key={choice.days} className={policyDays === choice.days ? 'is-chosen' : undefined}>
              <input type="radio" name="history-retention" value={choice.days} checked={policyDays === choice.days} onChange={() => { setPolicyDays(choice.days); setPolicyFeedback(null); }} />
              <b>{choice.big}</b><span>{choice.unit}</span>{choice.days === DEFAULT_RETENTION_DAYS && <small>Default</small>}
            </label>)}
          </div>
          <p className="history-hint">Counted from the last message. Opening or reading a chat does not reset it.</p>
        </fieldset>
        {pendingPolicy.removed > 0 && <p className="module-error" role="alert">Saving deletes {pendingPolicy.removed} older chat{pendingPolicy.removed === 1 ? '' : 's'} now. Download them first if you want a copy.</p>}
        <details className="history-more">
          <summary><ChevronDown size={14} aria-hidden="true" />How your history is kept</summary>
          <ul>
            <li>A new device shows your 50 most recent chats.</li>
            <li>This browser keeps a copy after you sign out. On a shared computer, delete your chats before you leave.</li>
            <li>Old chats are cleared when Arena AI opens, and every minute while it is open.</li>
            <li>Long chats stay saved in full, but only the latest messages are used to answer. The online AI provider has its own retention policy.</li>
          </ul>
        </details>
        <div className="history-data">
          <button type="button" className="history-data-button" onClick={exportChats}><Download size={16} aria-hidden="true" /><span>Download my chats<small>A .json file of every saved chat</small></span></button>
          <button type="button" className="history-data-button is-danger" disabled={loading || (!data.threads.length && canSave.current)} onClick={() => { setPolicyOpen(false); setToDelete('all'); }}><Trash2 size={16} aria-hidden="true" /><span>Delete all chats<small>From this device and your account</small></span></button>
        </div>
        {policyFeedback && <p className={policyFeedback.error ? 'module-error' : 'settings-notice'} role={policyFeedback.error ? 'alert' : 'status'}>{policyFeedback.text}</p>}
        <footer className="dialog-actions">
          <button type="button" className="arena-outline" onClick={() => setPolicyOpen(false)}>{policyFeedback && !policyFeedback.error ? 'Done' : 'Cancel'}</button>
          {(!policyFeedback || policyFeedback.error) && <button className="arena-primary" type="submit" disabled={loading || !canSave.current || (policyDays === data.retentionDays && !pendingPolicy.removed)}>{pendingPolicy.removed ? `Save and delete ${pendingPolicy.removed}` : 'Save'}</button>}
        </footer>
      </form>
    </Modal>
    <ConfirmModal isOpen={toDelete !== null} title={toDelete === 'all' ? 'Delete all conversations?' : 'Delete this conversation?'} description={toDelete === 'all' ? 'All your Arena AI chats will be permanently removed from your account and every device. Download a copy first if you need one.' : `“${toDelete?.title || ''}” will be permanently removed from your account and every device.`} confirmLabel={toDelete === 'all' ? 'Delete all chats' : 'Delete conversation'} isDestructive onCancel={() => setToDelete(null)} onConfirm={() => { if (!toDelete) return; const next: ChatHistory = toDelete === 'all' ? { ...data, threads: [], activeThreadId: null } : deleteThread(data, toDelete.id); if (canSave.current || toDelete === 'all') { saveHistory(browserHistoryStorage, userId, next); canSave.current = true; setStorageError(''); } dataRef.current = next; setData(next); setInput(''); setToDelete(null); if (toDelete === 'all') void sync.current?.deleteEverything().catch(() => showToast('Some chats are still in your account. Check your connection, then delete again.', 'error')); else sync.current?.deleted([toDelete.id]); }} />
    <Modal icon={<Pencil size={22} />} open={renameId !== null} title="Rename conversation" onClose={() => setRenameId(null)}><form className="module-form" onSubmit={event => { event.preventDefault(); if (!renameTitle.trim()) return; setData(current => ({ ...current, threads: current.threads.map(thread => thread.id === renameId ? { ...thread, title: renameTitle.trim() } : thread) })); setRenameId(null); }}><label><Req>Conversation name</Req><input autoFocus required maxLength={100} value={renameTitle} onChange={event => setRenameTitle(event.target.value)} /></label><footer className="dialog-actions"><button type="button" className="arena-outline" onClick={() => setRenameId(null)}>Cancel</button><button className="arena-primary" type="submit">Save name</button></footer></form></Modal>
  </div>;
};
