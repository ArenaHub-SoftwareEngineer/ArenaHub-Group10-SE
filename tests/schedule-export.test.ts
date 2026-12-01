import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { rowState, scheduleRows, scheduleText, scheduleWorkbook, WORKBOOK_COLUMNS } from '../src/lib/scheduleExport.ts';
import type { BracketDraft, Match } from '../src/lib/types.ts';

const NOW = Date.UTC(2026, 11, 1, 2, 0); // Dec 1, 10:00 Manila
const match = (id: string, over: Partial<Match> = {}) => ({ id, status: 'upcoming', round: 1, roundName: 'Round 1', matchNumber: id, matchFormat: 'Bo3',
  team1: { id: 'a', name: 'Alpha & Co' }, team2: { id: 'b', name: 'Bravo' }, score: { team1Score: 0, team2Score: 0 }, ...over }) as unknown as Match;
const bracket = { id: 'b1', title: 'Esports Week: MLBB', gameName: 'Mobile Legends: Bang Bang', matches: [
  match('3', { scheduledDate: '2026-12-02', scheduledTime: '9:00 AM' }),
  match('1', { scheduledDate: '2026-12-01', scheduledTime: '08:00' }),
  match('2', { scheduledDate: '2026-12-01', scheduledTime: '10:30', status: 'live', score: { team1Score: 1, team2Score: 0 } }),
  match('4'),
  match('5', { scheduledDate: '2026-12-01', scheduledTime: '07:00', team2: { id: 'x', name: 'BYE', isBye: true } as never }),
] } as unknown as BracketDraft;

test('rows are in start order, skip byes, put unscheduled last and mark late and live matches', () => {
  const rows = scheduleRows([bracket], () => 'game-mlbb', NOW);
  assert.deepEqual(rows.map(row => row.id), ['1', '2', '3', '4']);
  assert.deepEqual(rows.map(row => row.state), ['late', 'live', 'next', 'next']);
  assert.equal(rows[2].time, '09:00');
  assert.equal(rows[3].day, null);
  assert.equal(rows[1].score, '1-0');
  assert.equal(rows[0].gameShort, 'MLBB');
  assert.equal(rows[0].event, 'Esports Week');
  assert.equal(rowState(match('9', { status: 'completed' }), null, NOW), 'done');
});

test('copy text is grouped by day and readable in a chat', () => {
  const text = scheduleText(scheduleRows([bracket], () => 'game-mlbb', NOW));
  assert.match(text, /TUESDAY, DECEMBER 1, 2026\n08:00  MLBB · Alpha & Co vs Bravo \(Round 1, Bo3\)\n10:30 .* · LIVE 1-0/);
  assert.match(text, /TIME TO BE ANNOUNCED\n--:--  MLBB/);
});

test('the Excel file is a valid workbook with sized columns, a frozen header and escaped text', () => {
  const files = unzipSync(scheduleWorkbook(scheduleRows([bracket], () => 'game-mlbb', NOW)));
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/styles.xml']) assert.ok(files[part], part);
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
  assert.equal((sheet.match(/<col /g) || []).length, WORKBOOK_COLUMNS.length);
  assert.match(sheet, /state="frozen"/);
  assert.match(sheet, /Alpha &amp; Co/);
  assert.match(sheet, /<autoFilter ref="A1:K5"\/>/);
  assert.equal((sheet.match(/<row /g) || []).length, 5);
});
