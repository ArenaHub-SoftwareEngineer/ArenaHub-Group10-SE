// Team changes on published events, for the admin Teams page. Pure functions; firestoreService writes the result.
//   - rename: the team keeps its id, so its matches, results, logo and players stay attached.
//   - Battle Royale lobbies: squads can be added (up to 25) and removed while they have no recorded result.
// Adding or removing a team inside a drawn elimination bracket changes the draw (BYEs, who advances), so that
// is done in Bracket Studio, not here.
import type { BracketDraft, Match, Team } from './types';
import { MAX_LOBBY_TEAMS } from './formats/placement';
import { assertUniqueTeamNames } from './teamNames';

const clean = (name: string) => name.trim().replace(/\s+/g, ' ');

export function validTeamName(name: string) {
  const value = clean(name);
  if (value.length < 2 || value.length > 60) throw new Error('A team name needs 2 to 60 characters.');
  if (/^(bye|tbd)$/i.test(value)) throw new Error('"BYE" and "TBD" are reserved. Choose another name.');
  return value;
}

export function renameTeamInBracket(bracket: BracketDraft, teamId: string, name: string): BracketDraft {
  const value = validTeamName(name);
  const swap = <T extends { id: string; name: string } | undefined>(team: T): T => team && team.id === teamId ? { ...team, name: value } : team;
  const next: BracketDraft = {
    ...bracket,
    matches: bracket.matches.map((match: Match) => ({ ...match, team1: swap(match.team1), team2: swap(match.team2) })),
    ...(bracket.rosterTeams ? { rosterTeams: bracket.rosterTeams.map(team => swap(team) as Team) } : {}),
    ...(bracket.teams ? { teams: bracket.teams.map(team => team.id === teamId ? { ...team, name: value } : team) } : {}),
    ...(bracket.placement ? { placement: { ...bracket.placement, teams: bracket.placement.teams.map(team => swap(team)!) } } : {}),
  };
  const known = next.matches.some(m => m.team1?.id === teamId || m.team2?.id === teamId) || next.placement?.teams.some(t => t.id === teamId)
    || next.rosterTeams?.some(t => t.id === teamId);
  if (!known) throw new Error('This team is not in that game any more. Reload and try again.');
  assertUniqueTeamNames(next);
  return next;
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'squad';

export function addSquad(bracket: BracketDraft, input: { name: string; collegeCode?: string }, now = Date.now()): BracketDraft {
  const event = bracket.placement;
  if (!event) throw new Error('Squads can only be added to a Battle Royale lobby.');
  if (event.teams.length >= MAX_LOBBY_TEAMS) throw new Error(`The lobby is full: ${MAX_LOBBY_TEAMS} squads of four is 100 players.`);
  const name = validTeamName(input.name);
  const code = (input.collegeCode || '').trim().toUpperCase();
  if (code && event.teams.some(team => team.collegeCode.toUpperCase() === code)) throw new Error(`${code} already has a squad in this lobby.`);
  const squad = { id: `${bracket.id}-x${now.toString(36)}-${slug(name)}`, name, collegeCode: code };
  const teams = [...event.teams, squad];
  const next: BracketDraft = {
    ...bracket, teamsCount: teams.length,
    placement: { ...event, teams },
    teams: [...(bracket.teams || []), { id: squad.id, name, college: code, seed: teams.length }],
    rosterTeams: [...(bracket.rosterTeams || []), { id: squad.id, name, collegeCode: code, collegeId: '', gameId: 'game-codm-br', gameMode: 'br', seed: teams.length, winRate: 0, record: '', players: [] }],
  };
  assertUniqueTeamNames(next);
  return next;
}

/** True when the squad has a placement in any game, which would change other squads' standings if removed. */
export const squadHasResults = (bracket: BracketDraft, teamId: string) =>
  Boolean(bracket.placement?.games.some(game => game.results.some(result => result.teamId === teamId)));

export function removeSquad(bracket: BracketDraft, teamId: string): BracketDraft {
  const event = bracket.placement;
  if (!event) throw new Error('Only Battle Royale squads can be removed here. Bracket teams change in Bracket Studio.');
  const squad = event.teams.find(team => team.id === teamId);
  if (!squad) throw new Error('This squad is not in the lobby any more.');
  if (squadHasResults(bracket, teamId)) throw new Error(`${squad.name} already has results. Removing them would change the standings, so they stay.`);
  if (event.teams.length <= 2) throw new Error('A lobby needs at least two squads.');
  const teams = event.teams.filter(team => team.id !== teamId);
  const appearance = bracket.appearance?.teams?.[teamId]
    ? { ...bracket.appearance, teams: Object.fromEntries(Object.entries(bracket.appearance.teams!).filter(([id]) => id !== teamId)) } : bracket.appearance;
  return {
    ...bracket, teamsCount: teams.length, placement: { ...event, teams },
    teams: (bracket.teams || []).filter(team => team.id !== teamId),
    rosterTeams: (bracket.rosterTeams || []).filter(team => team.id !== teamId),
    ...(appearance ? { appearance } : {}),
  };
}
