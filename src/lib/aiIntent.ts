// Reads what the viewer wants to SEE (a bracket, a schedule, standings) and picks the live view of the system
// to show under the answer: which tournament, which game, which day. Deterministic, so the right view appears
// whether the model called the tool, picked the wrong one, or no model answered at all (the records path).
import type { BracketDraft } from './types';
import type { KnowledgeFocus, KnowledgeReference } from './tournamentKnowledge';
import { LEADERBOARD_QUESTION } from './tournamentKnowledge';
import { publicationGameKey } from './bracketPublication';
import { manilaToday } from './calendar';
import { isEmbed, MAX_BLOCKS, type AnswerBlock, type EmbedBlock, type GameKey } from './aiBlocks';

const BRACKET = /\b(brackets?|draw|tree|path to (?:the )?finals?|matchups?|pairings?|tournament (?:view|board))\b/i;
const SCHEDULE = /\b(sched(?:ule)?s?|iskedyul|calendar|fixtures?|today|tonight|tomorrow|bukas|ngayon|this week|upcoming|coming up|next (?:match|game)|plays? next|who(?:'s| is)? playing|susunod|maglalaro|kailan|what time|anong oras|when (?:is|are|do|does|will))\b/i;
const STANDINGS = /\b(standings?|rankings?|ranked|table|points table|who(?:'s| is) (?:leading|on top|first|1st)|nangunguna|records? so far|win[- ]loss)\b/i;
const SHOW = /\b(show|see|view|open|display|pull up|ipakita|patingin|tingnan)\b/i;

export function gameInQuestion(q: string): GameKey | undefined {
  if (/\bmlbb\b|mobile legends|\bml\b/i.test(q)) return 'mlbb';
  if (/\bdota/i.test(q)) return 'dota2';
  if (/\bcodm\b|call of duty/i.test(q)) return /battle royale|\bbr\b/i.test(q) ? 'codm-br' : 'codm-mp';
  if (/battle royale/i.test(q)) return 'codm-br';
  return undefined;
}
const gameOf = (b: BracketDraft) => publicationGameKey(b).replace(/^game-/, '') as GameKey;

/** "today", "tomorrow", "bukas" or a YYYY-MM-DD date in the question, as a Manila date. */
export function dateInQuestion(q: string, now = new Date()): string | undefined {
  const iso = q.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  if (/\b(tomorrow|bukas)\b/i.test(q)) return manilaToday(new Date(now.getTime() + 86_400_000));
  if (/\b(today|tonight|ngayon(?:g araw)?)\b/i.test(q)) return manilaToday(now);
  return undefined;
}

/** The one tournament a question is about, if it can be told: a title in the text, then the game, the page, the records used. */
function tournamentFor(q: string, brackets: BracketDraft[], game: GameKey | undefined, focus?: KnowledgeFocus, references: KnowledgeReference[] = []) {
  const text = q.toLowerCase();
  const titled = brackets.filter(b => b.title.trim().length > 3 && text.includes(b.title.toLowerCase()));
  if (titled.length === 1) return titled[0];
  const inGame = game ? brackets.filter(b => gameOf(b) === game) : [];
  if (inGame.length) return inGame[0];
  if (focus) { const b = brackets.find(x => x.id === focus.bracketId); if (b) return b; }
  const used = [...new Set(references.map(r => r.bracketId).filter(Boolean))];
  if (used.length === 1) return brackets.find(b => b.id === used[0]);
  return brackets.length === 1 ? brackets[0] : undefined;
}

/**
 * The live views a question asks to see. A follow-up like "show it" borrows the topic of the previous question.
 * Player leaderboard questions get none: they have their own table.
 */
export function intentBlocks(query: string, brackets: BracketDraft[], options: { focus?: KnowledgeFocus; references?: KnowledgeReference[]; previous?: string; now?: Date } = {}): EmbedBlock[] {
  if (!brackets.length || LEADERBOARD_QUESTION.test(query)) return [];
  const topical = BRACKET.test(query) || SCHEDULE.test(query) || STANDINGS.test(query);
  const q = !topical && SHOW.test(query) && options.previous ? `${options.previous} ${query}` : query;
  const game = gameInQuestion(q);
  const out: EmbedBlock[] = [];
  if (BRACKET.test(q)) {
    const b = tournamentFor(q, brackets, game, options.focus, options.references);
    out.push(b ? { kind: 'bracket', title: `${b.title} · ${b.format}`, bracketId: b.id, ...(options.focus?.matchId && options.focus.bracketId === b.id ? { focusMatchId: options.focus.matchId } : {}) }
      : { kind: 'bracket', title: 'Brackets', ...(game ? { game } : {}) });
  }
  if (SCHEDULE.test(q)) {
    const date = dateInQuestion(q, options.now);
    const b = !game && options.focus ? brackets.find(x => x.id === options.focus!.bracketId) : undefined;
    out.push({ kind: 'schedule', title: date ? `Schedule for ${date}` : 'Schedule (Manila time)', ...(game ? { game } : {}), ...(date ? { date } : {}), ...(b ? { bracketId: b.id } : {}) });
  }
  if (STANDINGS.test(q)) {
    const b = tournamentFor(q, brackets, game, options.focus, options.references);
    out.push(b ? { kind: 'standings', title: `${b.title} standings`, bracketId: b.id } : { kind: 'standings', title: 'Standings', ...(game ? { game } : {}) });
  }
  return out;
}

const embedKey = (b: EmbedBlock) => b.kind === 'schedule' ? 'schedule' : `${b.kind}:${b.bracketId || b.kind}`;
const general = (b: AnswerBlock) => (b.kind === 'bracket' || b.kind === 'standings') && !b.bracketId;

/**
 * What the answer shows: the views asked for first, then the tool tables and cards, without repeats.
 * One schedule view at most; a bracket with no id is dropped once a specific bracket is shown.
 */
export function mergeBlocks(intent: EmbedBlock[], found: AnswerBlock[]): AnswerBlock[] {
  const out: AnswerBlock[] = [];
  const seen = new Set<string>();
  for (const block of [...intent, ...found]) {
    if (isEmbed(block)) {
      const key = embedKey(block);
      if (seen.has(key)) continue;
      seen.add(key);
    } else if (out.some(b => JSON.stringify(b) === JSON.stringify(block))) continue;
    out.push(block);
  }
  // A pick-a-tournament view gives way once a specific one of the same kind is shown.
  return out.filter(b => !(general(b) && out.some(x => x.kind === b.kind && 'bracketId' in x && x.bracketId))).slice(0, MAX_BLOCKS);
}

/**
 * With a live bracket or schedule on screen, a records answer does not need to list every match in text:
 * keep the sentences, drop long bullet lists and the "more matches on the Brackets page" line.
 */
export function trimForViews(text: string, blocks: AnswerBlock[]): string {
  if (!blocks.some(b => b.kind === 'bracket' || b.kind === 'schedule')) return text;
  const lines = text.split('\n');
  const bullets = lines.filter(line => /^\s*(?:[-*•]|\d+\.)\s/.test(line)).length;
  if (bullets <= 4) return text;
  const kept = lines.filter(line => !/^\s*(?:[-*•]|\d+\.)\s/.test(line) && !/more (?:matches|games) on the \w+ page/i.test(line));
  const trimmed = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return trimmed.length > 20 ? `${trimmed}\n\nEvery match is in the live view below. Tap one to open it.` : text;
}
