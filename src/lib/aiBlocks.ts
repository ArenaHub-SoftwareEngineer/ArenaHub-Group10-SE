/**
 * Visual blocks attached to an Arena AI answer: tables and match cards built on the server from the records
 * the tools actually read, never from the model's text. Shared by the server (builds them) and the browser
 * (renders them and re-checks them when loading saved history, which lives in browser storage).
 */
export interface TableColumn { key: string; label: string; align?: 'left' | 'right'; /** Draw a bar scaled to the column's largest value. */ bar?: boolean }
export type Cell = string | number | null;
export interface TableBlock { kind: 'table'; title: string; subtitle?: string; columns: TableColumn[]; rows: Array<Record<string, Cell>>; note?: string }
export interface MatchCard {
  label: string; team1: string; team2: string; college1?: string; college2?: string;
  score: string | null; status: string; when: string | null; winner?: string | null;
  /** Where the card leads when clicked: the match page, or its bracket. */
  bracketId?: string; matchId?: string;
}
export interface MatchesBlock { kind: 'matches'; title: string; matches: MatchCard[] }
export type GameKey = 'mlbb' | 'dota2' | 'codm-mp' | 'codm-br';
export const GAME_KEYS: readonly GameKey[] = ['mlbb', 'dota2', 'codm-mp', 'codm-br'];
/**
 * Live views of the system itself, drawn in the browser from the published records it already holds, so they
 * stay current (also when an old chat is reopened). They carry only ids and filters, never data.
 */
export interface BracketEmbed { kind: 'bracket'; title: string; bracketId?: string; game?: GameKey; focusMatchId?: string }
export interface ScheduleEmbed { kind: 'schedule'; title: string; game?: GameKey; date?: string; bracketId?: string }
export interface StandingsEmbed { kind: 'standings'; title: string; bracketId?: string; game?: GameKey }
export type EmbedBlock = BracketEmbed | ScheduleEmbed | StandingsEmbed;
export type AnswerBlock = TableBlock | MatchesBlock | EmbedBlock;
export const isEmbed = (block: AnswerBlock): block is EmbedBlock => block.kind === 'bracket' || block.kind === 'schedule' || block.kind === 'standings';

export const MAX_BLOCKS = 4;
export const MAX_ROWS = 20;

const str = (value: unknown, max = 120) => typeof value === 'string' ? value.slice(0, max) : '';
const id = (value: unknown) => typeof value === 'string' && /^[\w.:-]{1,160}$/.test(value) ? value : undefined;
const gameKey = (value: unknown) => GAME_KEYS.includes(value as GameKey) ? value as GameKey : undefined;
const day = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
const cell = (value: unknown): Cell => typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' ? value.slice(0, 120) : null;

/** Keeps only well-formed blocks, with bounded sizes. Anything else is dropped, never rendered. */
export function parseBlocks(raw: unknown): AnswerBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_BLOCKS).flatMap((block: any): AnswerBlock[] => {
    if (block?.kind === 'table' && Array.isArray(block.columns) && Array.isArray(block.rows)) {
      const columns = block.columns.slice(0, 8).filter((c: any) => /^[a-z][a-zA-Z0-9]{0,30}$/.test(c?.key) && typeof c?.label === 'string')
        .map((c: any): TableColumn => ({ key: c.key, label: str(c.label, 40), ...(c.align === 'right' ? { align: 'right' } : {}), ...(c.bar === true ? { bar: true } : {}) }));
      if (!columns.length) return [];
      const rows = block.rows.slice(0, MAX_ROWS).map((row: any) => Object.fromEntries(columns.map((c: TableColumn) => [c.key, cell(row?.[c.key])])));
      return [{ kind: 'table', title: str(block.title), ...(block.subtitle ? { subtitle: str(block.subtitle, 200) } : {}), columns, rows, ...(block.note ? { note: str(block.note, 300) } : {}) }];
    }
    if (block?.kind === 'matches' && Array.isArray(block.matches)) {
      const matches = block.matches.slice(0, 12).map((m: any): MatchCard => ({
        label: str(m?.label), team1: str(m?.team1) || 'To be decided', team2: str(m?.team2) || 'To be decided',
        ...(m?.college1 ? { college1: str(m.college1, 30) } : {}), ...(m?.college2 ? { college2: str(m.college2, 30) } : {}),
        score: typeof m?.score === 'string' ? m.score.slice(0, 20) : null, status: str(m?.status, 30), when: typeof m?.when === 'string' ? m.when.slice(0, 80) : null,
        ...(m?.winner ? { winner: str(m.winner) } : {}),
        ...(id(m?.bracketId) ? { bracketId: id(m.bracketId) } : {}), ...(id(m?.matchId) ? { matchId: id(m.matchId) } : {}),
      }));
      return matches.length ? [{ kind: 'matches', title: str(block.title), matches }] : [];
    }
    if (block?.kind === 'bracket') {
      const bracketId = id(block.bracketId), game = gameKey(block.game), focusMatchId = id(block.focusMatchId);
      return [{ kind: 'bracket', title: str(block.title), ...(bracketId ? { bracketId } : {}), ...(game ? { game } : {}), ...(focusMatchId ? { focusMatchId } : {}) }];
    }
    if (block?.kind === 'schedule') {
      const game = gameKey(block.game), date = day(block.date), bracketId = id(block.bracketId);
      return [{ kind: 'schedule', title: str(block.title), ...(game ? { game } : {}), ...(date ? { date } : {}), ...(bracketId ? { bracketId } : {}) }];
    }
    if (block?.kind === 'standings') {
      const bracketId = id(block.bracketId), game = gameKey(block.game);
      return [{ kind: 'standings', title: str(block.title), ...(bracketId ? { bracketId } : {}), ...(game ? { game } : {}) }];
    }
    return [];
  });
}
