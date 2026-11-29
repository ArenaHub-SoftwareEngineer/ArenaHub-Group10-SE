// Who won a finished bracket or Battle Royale event, with everything the champion screen needs:
// team name and college, its logo and optional team picture, a colour, the game's official art and a theme.
// Pure apart from the institution lookup, so it is unit-tested.
import type { BracketDraft } from './types';
import { bracketProgress } from './liveResults';
import { computeStandings, placementChampion } from './formats/placement';
import { publicationGameKey } from './bracketPublication';
import { INSTITUTION_COLLEGES } from './colleges';

export type ChampionGame = 'mlbb' | 'dota2' | 'codm-mp' | 'codm-br' | 'other';

export interface ChampionTheme {
  /** Display name of the game on the champion screen. */
  label: string;
  /** Official publisher art already shipped with ArenaHub (see docs/DESIGN_ASSETS.md). */
  art?: string;
  /** Two scene colours that echo the game's own look: MLBB gold and blue, Dota red and bronze, CODM orange and olive. */
  primary: string;
  secondary: string;
}

export interface Champion {
  bracketId: string;
  teamId: string;
  name: string;
  collegeCode: string;
  collegeName?: string;
  color: string;
  logo?: string;
  photo?: string;
  game: ChampionGame;
  theme: ChampionTheme;
  eventTitle: string;
  /** One short line under the name: "Won the final 3–1" or "142 points over 10 games". */
  detail: string;
  runnerUp?: string;
}

export const CHAMPION_THEMES: Record<ChampionGame, ChampionTheme> = {
  mlbb: { label: 'Mobile Legends: Bang Bang', art: '/fairplay-mlbb.webp', primary: '#f5c451', secondary: '#3b82f6' },
  dota2: { label: 'Dota 2', art: '/fairplay-dota2.jpg', primary: '#e0412f', secondary: '#c9a227' },
  'codm-mp': { label: 'Call of Duty: Mobile · Multiplayer', art: '/fairplay-codm.webp', primary: '#ff8a1f', secondary: '#9fb36a' },
  'codm-br': { label: 'Call of Duty: Mobile · Battle Royale', art: '/fairplay-codm.webp', primary: '#ffb020', secondary: '#7fa650' },
  other: { label: 'Esports', primary: '#ff6600', secondary: '#f5c451' },
};

const FALLBACK_COLOR = '#ff6600';

export function championGame(bracket: Pick<BracketDraft, 'gameName' | 'gameId' | 'placement'>): ChampionGame {
  if (bracket.placement) return 'codm-br';
  const key = publicationGameKey(bracket);
  if (key === 'game-mlbb') return 'mlbb';
  if (key === 'game-dota2') return 'dota2';
  if (key === 'game-codm-br') return 'codm-br';
  if (key === 'game-codm-mp' || key === 'game-codm') return 'codm-mp';
  const name = `${bracket.gameName || ''} ${bracket.gameId || ''}`.toLowerCase();
  if (/mobile legends|mlbb/.test(name)) return 'mlbb';
  if (/dota/.test(name)) return 'dota2';
  if (/battle royale|codm-br/.test(name)) return 'codm-br';
  if (/call of duty|codm/.test(name)) return 'codm-mp';
  return 'other';
}

const college = (code: string) => INSTITUTION_COLLEGES.find(entry => entry.code.toUpperCase() === code.trim().toUpperCase());

export function championOf(bracket: BracketDraft): Champion | null {
  const game = championGame(bracket);
  const theme = CHAMPION_THEMES[game];
  const base = (teamId: string, name: string, code: string) => {
    const badge = bracket.appearance?.teams?.[teamId];
    const info = code ? college(code) : undefined;
    return {
      bracketId: bracket.id, teamId, name, collegeCode: code.toUpperCase(), collegeName: info?.name,
      color: badge?.color || info?.color || FALLBACK_COLOR, logo: badge?.image, photo: badge?.photo,
      game, theme, eventTitle: bracket.title,
    };
  };

  if (bracket.placement) {
    const won = placementChampion(bracket.placement);
    if (!won) return null;
    const squad = bracket.placement.teams.find(team => team.id === won.teamId);
    if (!squad) return null;
    const standings = computeStandings(bracket.placement);
    const row = standings.find(entry => entry.teamId === won.teamId);
    const played = bracket.placement.games.filter(entry => entry.status === 'completed').length;
    const detail = won.how !== 'points'
      ? `Won ${won.gameLabel} on match point${won.how === 'endgame' ? ' (EndGame)' : ''} · ${row?.total ?? 0} points`
      : `${row?.total ?? 0} points over ${played} game${played === 1 ? '' : 's'} · ${row?.kills ?? 0} eliminations`;
    const runnerUp = standings.find(entry => entry.teamId !== won.teamId)?.name;
    return { ...base(squad.id, squad.name, squad.collegeCode), detail, runnerUp };
  }

  const { champion } = bracketProgress(bracket);
  if (!champion) return null;
  const final = [...bracket.matches].sort((a, b) => b.round - a.round)
    .find(match => !match.nextMatchId && match.status === 'completed' && match.winnerId === champion.id);
  const other = final && [final.team1, final.team2].find(team => team && team.id !== champion.id);
  const won = final && (final.team1?.id === champion.id ? [final.score.team1Score, final.score.team2Score] : [final.score.team2Score, final.score.team1Score]);
  const detail = won && other ? `Beat ${other.name} ${won[0]}–${won[1]} in the ${final!.roundName || 'final'}` : 'Tournament champion';
  return { ...base(champion.id, champion.name, champion.collegeCode || ''), detail, runnerUp: other?.name };
}

/** Each champion moment plays once by itself per browser; the Champion button replays it. */
export const championSeenKey = (champion: Pick<Champion, 'bracketId' | 'teamId'>) => `ah.champion.${champion.bracketId}.${champion.teamId}`;
