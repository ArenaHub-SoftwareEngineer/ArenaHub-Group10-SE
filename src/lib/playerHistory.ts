// Player history across seasons.
// A student keeps one random public `personId` in every roster they play in. The link from student ID to personId
// lives only in the staff-only `people` collection, so public pages can group a player's events without ever
// seeing (or being able to guess) the student ID.
import type { BracketDraft, Player } from './types';
import { bracketTeams } from './data/tournamentDocs';
import { championOf } from './champion';
import { NO_SEASON, seasonOf } from './seasons';

/** Student IDs such as 2021-01234: letters, digits and dashes. */
export const STUDENT_ID_PATTERN = /^[A-Za-z0-9-]{4,30}$/;

/** The staff-only `people` document id for a student ID, or '' when it cannot be used. */
export function studentKey(studentId?: string): string {
  const key = (studentId || '').trim().toLowerCase().replace(/\s+/g, '');
  return STUDENT_ID_PATTERN.test(key) ? key : '';
}

/** A new random public id: 20 characters, unrelated to the student ID. */
export function newPersonId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return 'p' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').slice(0, 19);
}

export type HistoryResult = 'champion' | 'runner-up' | 'played';

export interface HistoryEntry {
  bracketId: string; season: string; gameName: string; eventTitle: string;
  teamName: string; collegeCode: string; ign: string; role: string;
  result: HistoryResult; current: boolean;
}

const yearOf = (season: string) => Number(season.match(/\b(20\d{2})\b/)?.[1] || 0);

/**
 * Every event each linked player took part in, newest season first.
 * `currentIds` are the published (this season) brackets; everything else is a past season.
 */
export function buildPlayerHistory(brackets: BracketDraft[], currentIds: Set<string>): Map<string, HistoryEntry[]> {
  const history = new Map<string, HistoryEntry[]>();
  const seen = new Set<string>();
  for (const bracket of brackets) {
    if (seen.has(bracket.id)) continue;
    seen.add(bracket.id);
    const champion = championOf(bracket);
    for (const team of bracketTeams(bracket)) {
      const result: HistoryResult = champion?.teamId === team.id ? 'champion'
        : champion?.runnerUp && champion.runnerUp === team.name ? 'runner-up' : 'played';
      for (const player of team.players || []) {
        if (!player.personId) continue;
        const entries = history.get(player.personId) || [];
        if (entries.some(entry => entry.bracketId === bracket.id)) continue;
        const current = currentIds.has(bracket.id);
        const season = seasonOf(bracket);
        entries.push({
          bracketId: bracket.id, season: current && season === NO_SEASON ? 'This season' : season, gameName: bracket.gameName || bracket.title, eventTitle: bracket.title,
          teamName: team.name, collegeCode: (team.collegeCode || '').toUpperCase(), ign: player.ign, role: player.role,
          result, current,
        });
        history.set(player.personId, entries);
      }
    }
  }
  for (const entries of history.values()) {
    entries.sort((a, b) => Number(b.current) - Number(a.current) || yearOf(b.season) - yearOf(a.season)
      || a.season.localeCompare(b.season) || a.gameName.localeCompare(b.gameName));
  }
  return history;
}

/** The player's events, or none when the player is not linked. */
export const historyOf = (history: Map<string, HistoryEntry[]>, player: Pick<Player, 'personId'>) =>
  player.personId ? history.get(player.personId) || [] : [];

export const RESULT_LABEL: Record<HistoryResult, string> = { champion: 'Champion', 'runner-up': 'Runner-up', played: 'Played' };
