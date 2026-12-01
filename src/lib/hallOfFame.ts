// Hall of champions: who won each game, year by year (MLBB, CODM Multiplayer, CODM Battle Royale, Dota 2).
// Two sources, merged per year and game:
//   - records the organizers type in (hallOfFame/{year}_{game}), for years before ArenaHub or to correct a result,
//   - champions of finished brackets in ArenaHub, found automatically (championOf).
// A typed record wins over a bracket champion for the same year and game. Pure apart from the college lookup, so it is unit-tested.
import type { BracketDraft } from './types';
import { CHAMPION_THEMES, championOf, type Champion, type ChampionGame } from './champion';
import { seasonOf } from './seasons';
import { INSTITUTION_COLLEGES } from './colleges';

export type HallGame = Exclude<ChampionGame, 'other'>;
/** The order the hall shows the games in. */
export const HALL_GAMES: HallGame[] = ['mlbb', 'codm-mp', 'codm-br', 'dota2'];
export const HALL_GAME_LABEL: Record<HallGame, string> = { mlbb: 'MLBB', 'codm-mp': 'CODM Multiplayer', 'codm-br': 'CODM Battle Royale', dota2: 'Dota 2' };
/** Generated placeholder pictures (docs/DESIGN_ASSETS.md) shown until a real team picture is added. */
export const HALL_SAMPLE_PHOTO: Record<HallGame, string> = {
  mlbb: '/media/champions/sample-1.webp', 'codm-mp': '/media/champions/sample-3.webp', 'codm-br': '/media/champions/sample-4.webp', dota2: '/media/champions/sample-2.webp',
};
export const HALL_TEXT_MAX = { teamName: 60, runnerUp: 60, detail: 120 } as const;
/** Inline picture cap (characters of the data URL). The hall shows it big, so it may be larger than a bracket badge. */
export const HALL_PHOTO_MAX = 360_000;

/** What is stored in hallOfFame/{year}_{game}. */
export interface HallRecord {
  year: number;
  game: HallGame;
  teamName: string;
  collegeCode?: string;
  runnerUp?: string;
  detail?: string;
  photo?: string;
}

export interface HallEntry extends HallRecord {
  id: string;
  source: 'record' | 'bracket';
  collegeName?: string;
  color: string;
  logo?: string;
  bracketId?: string;
}

export const hallId = (year: number, game: HallGame) => `${year}_${game}`;
const FALLBACK_COLOR = '#ff6600';
const collegeOf = (code?: string) => code ? INSTITUTION_COLLEGES.find(entry => entry.code.toUpperCase() === code.trim().toUpperCase()) : undefined;

/** "Palaro 2025" -> 2025. A bracket with no year in its season falls back to the year it was made. */
export function yearOf(event: Pick<BracketDraft, 'season' | 'createdAt'>): number | undefined {
  const match = /(19|20)\d{2}/.exec(seasonOf(event));
  if (match) return Number(match[0]);
  const made = event.createdAt ? new Date(event.createdAt) : undefined;
  return made && !Number.isNaN(made.getTime()) ? made.getFullYear() : undefined;
}

/** Returns a problem to show, or '' when the record can be saved. */
export function hallProblem(record: Partial<HallRecord>, now = new Date()): string {
  const year = Number(record.year);
  if (!Number.isInteger(year) || year < 2000 || year > now.getFullYear() + 1) return `Enter a year from 2000 to ${now.getFullYear() + 1}.`;
  if (!record.game || !HALL_GAMES.includes(record.game)) return 'Choose the game.';
  const name = (record.teamName || '').trim();
  if (name.length < 2) return 'Enter the winning team’s name.';
  if (name.length > HALL_TEXT_MAX.teamName) return `Keep the team name under ${HALL_TEXT_MAX.teamName} characters.`;
  if ((record.runnerUp || '').trim().length > HALL_TEXT_MAX.runnerUp) return `Keep the runner-up under ${HALL_TEXT_MAX.runnerUp} characters.`;
  if ((record.detail || '').trim().length > HALL_TEXT_MAX.detail) return `Keep the note under ${HALL_TEXT_MAX.detail} characters.`;
  if (record.photo && (record.photo.length > HALL_PHOTO_MAX || !/^data:image\/(jpeg|webp|png);base64,/.test(record.photo))) return 'The team picture is too large. Choose another one.';
  return '';
}

/** The stored shape: trimmed, with empty optional fields left out (the rules accept only these keys). */
export function cleanHallRecord(record: HallRecord): HallRecord {
  const out: HallRecord = { year: Number(record.year), game: record.game, teamName: record.teamName.trim() };
  const code = (record.collegeCode || '').trim().toUpperCase();
  if (code) out.collegeCode = code;
  if (record.runnerUp?.trim()) out.runnerUp = record.runnerUp.trim();
  if (record.detail?.trim()) out.detail = record.detail.trim();
  if (record.photo) out.photo = record.photo;
  return out;
}

/** Merge typed records with bracket champions. `logos` maps a college code to the logo the Teams page uses. */
export function buildHall(records: HallRecord[], events: BracketDraft[], logos: Record<string, string | undefined> = {}): HallEntry[] {
  const entries = new Map<string, HallEntry>();
  // Oldest first, so when one game has two finished brackets in a year the later one wins.
  const ordered = [...events].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  for (const event of ordered) {
    const champion = championOf(event);
    const year = yearOf(event);
    if (!champion || !year || champion.game === 'other') continue;
    const id = hallId(year, champion.game);
    entries.set(id, {
      id, source: 'bracket', year, game: champion.game, teamName: champion.name, collegeCode: champion.collegeCode || undefined,
      collegeName: champion.collegeName, color: champion.color, logo: champion.logo || logos[champion.collegeCode], photo: champion.photo,
      detail: champion.detail, runnerUp: champion.runnerUp, bracketId: event.id,
    });
  }
  for (const record of records) {
    if (!HALL_GAMES.includes(record.game) || !Number.isInteger(record.year)) continue;
    const id = hallId(record.year, record.game);
    const college = collegeOf(record.collegeCode);
    const code = (record.collegeCode || '').toUpperCase();
    entries.set(id, {
      ...record, id, source: 'record', collegeCode: code || undefined, collegeName: college?.name,
      color: college?.color || FALLBACK_COLOR, logo: code ? logos[code] : undefined,
    });
  }
  return [...entries.values()].sort((a, b) => b.year - a.year || HALL_GAMES.indexOf(a.game) - HALL_GAMES.indexOf(b.game));
}

/** Years the hall offers: this year and last year always (so there is a place to add them), plus every year on record. */
export function hallYears(entries: Pick<HallEntry, 'year'>[], now = new Date()): number[] {
  const years = new Set([now.getFullYear(), now.getFullYear() - 1, ...entries.map(entry => entry.year)]);
  return [...years].sort((a, b) => b - a);
}

/** The champion screen's data for one hall entry. A sample (empty slot) uses the placeholder picture. */
export function hallChampion(entry: HallEntry | undefined, year: number, game: HallGame): Champion & { sample: boolean } {
  const theme = CHAMPION_THEMES[game];
  if (!entry) return {
    bracketId: `hall-${year}`, teamId: game, name: `${year} champion`, collegeCode: String(year), color: FALLBACK_COLOR, game, theme,
    eventTitle: `${year} season`, detail: 'To be added by the organizers', photo: HALL_SAMPLE_PHOTO[game], sample: true,
  };
  return {
    bracketId: entry.bracketId || `hall-${year}`, teamId: entry.id, name: entry.teamName, collegeCode: entry.collegeCode || '',
    collegeName: entry.collegeName, color: entry.color, logo: entry.logo, photo: entry.photo || HALL_SAMPLE_PHOTO[game], game, theme,
    eventTitle: `${year} season`, detail: entry.detail || `${year} ${HALL_GAME_LABEL[game]} champion`, runnerUp: entry.runnerUp, sample: !entry.photo,
  };
}
