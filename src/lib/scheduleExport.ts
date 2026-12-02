// The admin schedule as rows, as text to paste into a chat, and as a real Excel workbook.
// Pure functions (types and fflate only, no DOM or Firebase), unit-tested in tests/schedule-export.test.ts.
import { strToU8, zipSync } from 'fflate';
import type { BracketDraft, Match } from './types';
import { scheduleDate, timeOrder } from './calendar';
import { matchName } from './matchName';
import { scheduleMatches } from './formats/placement';
import { isBye, shortGame, startsAt } from './adminInsights';

export type RowState = 'live' | 'done' | 'alert' | 'late' | 'next';

export interface ScheduleRow {
  id: string;
  bracketId: string;
  gameKey: string;
  /** Manila calendar day, YYYY-MM-DD, or null when no date is set. */
  day: string | null;
  /** 24-hour HH:MM in Manila, or null when no time is set. */
  time: string | null;
  at: number | null;
  game: string;
  gameShort: string;
  event: string;
  round: string;
  match: string;
  team1: string;
  team2: string;
  /** Battle Royale lobby game: every squad plays at once, so there is no "vs". */
  lobby?: boolean;
  format: string;
  state: RowState;
  score: string;
}

/** A match counts as late this many minutes after its start time. */
export const LATE_AFTER = 10 * 60_000;

export function rowState(match: Match, at: number | null, now: number): RowState {
  if (match.status === 'live') return 'live';
  if (match.status === 'completed') return 'done';
  if (match.status === 'alert') return 'alert';
  return at !== null && at < now - LATE_AFTER ? 'late' : 'next';
}

export const STATE_WORD: Record<RowState, string> = { live: 'Live', done: 'Played', alert: 'On hold', late: 'Late', next: 'Upcoming' };

/** Every published match (byes left out), in start order; matches with no date or time go last. */
export function scheduleRows(brackets: BracketDraft[], gameKey: (bracket: BracketDraft) => string, now: number): ScheduleRow[] {
  const rows = brackets.flatMap(bracket => scheduleMatches(bracket).filter(match => match.lobby ? !match.inactive : !isBye(match)).map(match => {
    const day = scheduleDate(match.scheduledDate?.trim() || '');
    const minutes = timeOrder(match.scheduledTime?.trim() || '');
    const time = minutes === 9999 ? null : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    const at = startsAt(match);
    const played = match.status === 'live' || match.status === 'completed';
    return {
      id: match.id, bracketId: bracket.id, gameKey: gameKey(bracket), day, time, at,
      game: bracket.gameName || bracket.title, gameShort: shortGame(bracket.gameName || bracket.title), event: bracket.title.split(':')[0].trim(),
      round: match.roundName || '', match: matchName(match), team1: match.lobby ? `${match.lobby.squads} squads` : match.team1?.name || 'To be decided',
      team2: match.lobby ? 'Battle Royale lobby' : match.team2?.name || 'To be decided', ...(match.lobby ? { lobby: true } : {}),
      format: match.matchFormat || '', state: rowState(match, at, now),
      score: !played ? '' : match.lobby ? match.lobby.winner ?? '' : `${match.score.team1Score}-${match.score.team2Score}`,
    } satisfies ScheduleRow;
  }));
  return rows.sort((a, b) => (a.day ?? '9999').localeCompare(b.day ?? '9999') || (a.time ?? '99').localeCompare(b.time ?? '99')
    || a.game.localeCompare(b.game) || a.match.localeCompare(b.match, undefined, { numeric: true }));
}

/** "Mon, Nov 30" (with the year when it is not the current one), in Manila time. */
export function dayLabel(day: string, long = false, thisYear = new Date().getFullYear()): string {
  const date = new Date(`${day}T12:00:00+08:00`);
  const year = Number(day.slice(0, 4));
  return date.toLocaleDateString('en-US', { timeZone: 'Asia/Manila', weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric', ...(year !== thisYear || long ? { year: 'numeric' } : {}) });
}

/** The schedule as plain text grouped by day: ready to paste into Messenger, a group chat or a document. */
export function scheduleText(rows: ScheduleRow[], title = 'ArenaHub match schedule'): string {
  const lines = [title, ''];
  let day: string | null | undefined;
  for (const row of rows) {
    if (row.day !== day) {
      if (day !== undefined) lines.push('');
      day = row.day;
      lines.push(row.day ? dayLabel(row.day, true).toUpperCase() : 'TIME TO BE ANNOUNCED');
    }
    const result = row.state === 'live' ? ` · LIVE ${row.score}` : row.state === 'done' ? ` · Final ${row.score}` : '';
    lines.push(`${row.time ?? '--:--'}  ${row.gameShort} · ${row.lobby ? `${row.team1} in one lobby` : `${row.team1} vs ${row.team2}`} (${[row.round, row.format].filter(Boolean).join(', ')})${result}`);
  }
  return lines.join('\n');
}

const XML_ESCAPE: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const xml = (value: string) => value.replace(/[&<>"]/g, ch => XML_ESCAPE[ch]).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const column = (index: number) => { let name = ''; for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name; return name; };

export const WORKBOOK_COLUMNS = [
  { title: 'Day', width: 22 }, { title: 'Time', width: 8 }, { title: 'Game', width: 26 }, { title: 'Event', width: 28 },
  { title: 'Round', width: 18 }, { title: 'Match', width: 12 }, { title: 'Team 1', width: 26 }, { title: 'Team 2', width: 26 },
  { title: 'Format', width: 8 }, { title: 'Status', width: 11 }, { title: 'Score', width: 8 },
] as const;

export function workbookCells(rows: ScheduleRow[]): string[][] {
  return rows.map(row => [row.day ? dayLabel(row.day, true) : 'Time to be announced', row.time ?? '', row.game, row.event, row.round, row.match,
    row.team1, row.team2, row.format, STATE_WORD[row.state], row.score]);
}

/**
 * A real .xlsx (Office Open XML): sized columns, a bold frozen header with filters, and one row per match.
 * Cells are inline text, so Excel and WPS never re-read dates or scores such as "2-0" as numbers.
 */
export function scheduleWorkbook(rows: ScheduleRow[]): Uint8Array {
  const cells = workbookCells(rows);
  const last = column(WORKBOOK_COLUMNS.length - 1);
  const cell = (ref: string, text: string, style: number) => `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
  const header = `<row r="1" ht="22" customHeight="1">${WORKBOOK_COLUMNS.map((col, i) => cell(`${column(i)}1`, col.title, 1)).join('')}</row>`;
  const body = cells.map((values, r) => `<row r="${r + 2}">${values.map((value, i) => cell(`${column(i)}${r + 2}`, value, i === 0 ? 2 : 0)).join('')}</row>`).join('');
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
<cols>${WORKBOOK_COLUMNS.map((col, i) => `<col min="${i + 1}" max="${i + 1}" width="${col.width}" customWidth="1"/>`).join('')}</cols>
<sheetData>${header}${body}</sheetData>
<autoFilter ref="A1:${last}${Math.max(1, cells.length + 1)}"/>
</worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFF6600"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  return zipSync({
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Schedule" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Schedule!$A$1:$${last}$${Math.max(1, cells.length + 1)}</definedName></definedNames></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
    'xl/styles.xml': strToU8(styles),
  });
}
