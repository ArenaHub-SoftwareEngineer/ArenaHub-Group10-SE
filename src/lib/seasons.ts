// Seasons: every bracket belongs to one, such as "Palaro 2025".
// Staff set it when publishing. Older brackets without one fall back to the year they were created,
// so a past event always has a season to be listed under.
import type { BracketDraft } from './types';

export const SEASON_MAX = 40;
/** Where brackets with neither a season nor a dated createdAt are listed. */
export const NO_SEASON = 'Earlier events';

const yearIn = (text?: string) => text?.match(/\b(20\d{2})\b/)?.[1];

export function cleanSeason(value?: string) {
  return (value || '').replace(/\s+/g, ' ').trim().slice(0, SEASON_MAX);
}

/** The season a bracket is listed under. */
export function seasonOf(bracket: Pick<BracketDraft, 'season' | 'createdAt'>): string {
  return cleanSeason(bracket.season) || yearIn(bracket.createdAt) || NO_SEASON;
}

/** What the publish form starts with: the bracket's own season, else the newest published one, else this year. */
export function suggestedSeason(draft: Pick<BracketDraft, 'season'> | null, published: Pick<BracketDraft, 'season' | 'createdAt'>[], now = new Date()) {
  const own = cleanSeason(draft?.season);
  if (own) return own;
  const labelled = published.map(bracket => cleanSeason(bracket.season)).filter(Boolean);
  return labelled[0] || `Palaro ${now.getFullYear()}`;
}

/** Sort key: the newest year first, then by name. Seasons without a year go last. */
const seasonYear = (season: string) => Number(yearIn(season) || 0);

export interface Season { name: string; events: BracketDraft[] }

/** Groups brackets by season, newest first. */
export function groupSeasons(brackets: BracketDraft[]): Season[] {
  const groups = new Map<string, BracketDraft[]>();
  for (const bracket of brackets) {
    const name = seasonOf(bracket);
    groups.set(name, [...(groups.get(name) || []), bracket]);
  }
  return [...groups.entries()]
    .map(([name, events]) => ({ name, events }))
    .sort((a, b) => seasonYear(b.name) - seasonYear(a.name) || a.name.localeCompare(b.name));
}
