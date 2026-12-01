// "Make an MLBB bracket for the 14 colleges": the organizer means the school's own teams, so Arena AI
// fills in their registered names instead of building "Team 1..14" placeholders.
import type { BracketDraft } from './types';
import { INSTITUTION_COLLEGES } from './colleges';
import { bracketTeams } from './data/tournamentDocs';
import { publicationGameKey } from './bracketPublication';

const GAME_KEY: Record<string, string> = {
  'Mobile Legends: Bang Bang': 'game-mlbb', 'Dota 2': 'game-dota2', 'Call of Duty: Mobile Multiplayer': 'game-codm-mp',
};

/** "for the 14 colleges", "all colleges", "every college", "each participating college". */
export function collegeRequest(prompt: string): { all: boolean; count: number | null } | null {
  const match = prompt.match(/\b(all(?:\s+the)?|every|each|the)?\s*(\d+)?\s*(?:participating\s+|competing\s+)?colleges?\b(?!\s+of\b)/i);
  if (!match || (!match[1] && !match[2])) return null;
  return { all: /^(?:all|every|each)/i.test(match[1] || ''), count: match[2] ? Number(match[2]) : null };
}

/**
 * One name per college: the team it registered for this game, else the name it uses in another game,
 * else the college code.
 */
export function collegeRoster(events: BracketDraft[], game: string | null): Array<{ name: string; college: string }> {
  const key = game ? GAME_KEY[game] : undefined;
  const ordered = [...events].sort((a, b) => Number(publicationGameKey(b) === key) - Number(publicationGameKey(a) === key));
  return INSTITUTION_COLLEGES.map(college => {
    const code = college.code.toUpperCase();
    for (const event of ordered) {
      const team = bracketTeams(event).find(entry => (entry.collegeCode || '').trim().toUpperCase() === code && !entry.isBye);
      if (team) return { name: team.name, college: college.code };
    }
    return { name: college.code, college: college.code };
  });
}

/**
 * Adds a roster section to a prompt that asks for the colleges without naming them. Returns a question
 * instead when the count leaves it unclear which colleges play.
 */
export function withCollegeRoster(prompt: string, game: string | null, events: BracketDraft[]):
  { prompt: string } | { question: string } {
  const asked = collegeRequest(prompt);
  if (!asked) return { prompt };
  const roster = collegeRoster(events, game);
  if (asked.count !== null && asked.count !== roster.length && !asked.all) {
    return { question: `There are ${roster.length} colleges set up. Which ${asked.count} are playing? List them, for example: ${roster.slice(0, 3).map(team => team.college).join(', ')}.` };
  }
  // Same line, after a full stop: a new line would turn the request into the bracket title, and
  // "bo3\nTeams" would read as "3 teams".
  return { prompt: `${prompt.trim().replace(/[.\s]+$/, '')}. Teams: ${roster.map(team => team.name).join(', ')}` };
}
