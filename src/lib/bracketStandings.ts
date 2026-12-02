// Standings read straight from a published bracket, so they move the moment an organizer saves a score.
// Every team that appears anywhere in the bracket gets a row, including teams that have not played yet.
//   Elimination brackets: Champion, then teams still in (by record), then teams that are out, placed by how far
//   they got ("5th–8th" when several went out in the same round). A loss only knocks a team out when the bracket
//   has nowhere to send the loser (no lower-bracket or third-place match takes it).
//   Round robin and Swiss: one table by series wins (Swiss adds Buchholz), then game difference, then seed.
// Records count played series only; BYEs are listed apart and never count as games.
import type { Match, Team, TournamentFormat } from './types';
import { completedSeries } from './standings';
import { swissStandings } from './formats/swiss';

export type TeamState = 'champion' | 'live' | 'alive' | 'out';

export interface StandingRow {
  team: Team;
  /** Competition place (teams out in the same round share it). */
  place: number;
  /** "Champion", "Runner-up", "3rd", "5th–8th"; empty while the team is still in an unfinished elimination bracket. */
  placeLabel: string;
  state: TeamState;
  wins: number;
  losses: number;
  gameWins: number;
  gameLosses: number;
  byes: number;
  /** Furthest round the team is listed in, or the round it went out in. */
  reached: string;
  /** Up to the last five results, oldest first. */
  form: Array<'W' | 'L'>;
  next?: { match: Match; opponent?: Team };
  buchholz?: number;
}

export interface BracketTable {
  format: TournamentFormat;
  elimination: boolean;
  rows: StandingRow[];
  total: number;
  played: number;
  live: number;
  champion?: Team;
  /** Changes whenever a result, a status or a team slot changes. Used to flash "Updated". */
  signature: string;
}

const isPlaying = (team?: Team): team is Team => Boolean(team?.id && !team.isBye && !['bye', 'tbd', ''].includes(team.name.trim().toLowerCase()));
const isBye = (team?: Team) => Boolean(team && (team.isBye || team.name.trim().toLowerCase() === 'bye'));

export function ordinal(n: number) {
  const tail = n % 100;
  if (tail >= 11 && tail <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th'}`;
}

/** Later rounds sort later; a final sorts after the round it shares a number with; a third-place match just before it. */
function depth(match: Match) {
  const consolation = !!match.sources?.length && match.sources.every(source => source?.result === 'loser');
  return match.round * 10 + (match.bracketType === 'final' ? 5 : 0) - (consolation ? 1 : 0);
}

function when(match: Match) { return `${match.scheduledDate || '9999-99-99'} ${match.scheduledTime || '99:99'}`; }

export function bracketStandings(matches: Match[]): BracketTable {
  const active = matches.filter(match => !match.inactive);
  const format: TournamentFormat = active.find(match => match.tournamentFormat)?.tournamentFormat || 'single-elimination';
  const elimination = format === 'single-elimination' || format === 'double-elimination';
  const real = active.filter(match => !isBye(match.team1) && !isBye(match.team2));
  const played = real.filter(match => match.status === 'completed').length;
  const live = real.filter(match => match.status === 'live').length;
  const signature = active.map(match => `${match.id}:${match.status}:${match.score?.team1Score ?? ''}-${match.score?.team2Score ?? ''}:${match.winnerId || ''}:${match.team1?.id || ''}:${match.team2?.id || ''}`).join('|');

  // Every team in the bracket, in seed order, first appearance wins.
  const teams = new Map<string, Team>();
  for (const match of [...active].sort((a, b) => a.round - b.round)) for (const team of [match.team1, match.team2]) if (isPlaying(team) && !teams.has(team.id)) teams.set(team.id, team);

  const series = completedSeries(active);
  const stats = new Map<string, { wins: number; losses: number; gameWins: number; gameLosses: number; byes: number; results: Array<{ match: Match; won: boolean }> }>();
  const stat = (id: string) => { let row = stats.get(id); if (!row) stats.set(id, row = { wins: 0, losses: 0, gameWins: 0, gameLosses: 0, byes: 0, results: [] }); return row; };
  for (const { match, winner, team1, team2 } of series) {
    for (const [team, side] of [[team1, 0], [team2, 1]] as const) {
      const row = stat(team.id), won = team.id === winner;
      row.wins += Number(won); row.losses += Number(!won);
      row.gameWins += side === 0 ? match.score.team1Score : match.score.team2Score;
      row.gameLosses += side === 0 ? match.score.team2Score : match.score.team1Score;
      row.results.push({ match, won });
    }
  }
  for (const match of active) {
    const one = isBye(match.team1), two = isBye(match.team2);
    if (one === two) continue;
    const team = one ? match.team2 : match.team1;
    if (isPlaying(team) && (match.status === 'completed' || match.winnerId === team.id)) stat(team.id).byes += 1;
  }

  // Where each loser goes: a match that takes "loser of X" keeps the team alive.
  const loserGoes = new Set(active.flatMap(match => (match.sources || []).filter(source => source?.result === 'loser').map(source => source!.matchId)));

  // Champion: the last match with nowhere to go, once every real match is played.
  let champion: Team | undefined;
  if (real.length && played === real.length) {
    if (elimination) {
      // A grand final whose reset was not needed points at an inactive match, so it counts as the last one.
      const activeIds = new Set(active.map(match => match.id));
      const final = [...real].sort((a, b) => depth(b) - depth(a)).find(match => !(match.nextMatchId && activeIds.has(match.nextMatchId)) && !(match.sources?.length && match.sources.every(source => source?.result === 'loser')));
      const winner = final && series.find(entry => entry.match.id === final.id)?.winner;
      champion = winner ? teams.get(winner) : undefined;
    }
  }

  const swiss = format === 'swiss' ? new Map(swissStandings(active).map(row => [row.team.id, row])) : null;

  const rows = [...teams.values()].map(team => {
    const row = stat(team.id);
    const mine = active.filter(match => match.team1?.id === team.id || match.team2?.id === team.id);
    const results = [...row.results].sort((a, b) => depth(a.match) - depth(b.match));
    const pending = mine.filter(match => match.status !== 'completed').sort((a, b) => a.round - b.round || when(a).localeCompare(when(b)));
    const isLive = pending.some(match => match.status === 'live');
    const knockout = elimination ? results.find(result => !result.won && !loserGoes.has(result.match.id)) : undefined;
    const out = !!knockout && !pending.length && champion?.id !== team.id;
    const furthest = [...mine].sort((a, b) => depth(b) - depth(a))[0];
    const nextMatch = pending[0];
    const opponent = nextMatch && [nextMatch.team1, nextMatch.team2].find(side => isPlaying(side) && side.id !== team.id);
    const swissRow = swiss?.get(team.id);
    return {
      team,
      place: 0,
      placeLabel: '',
      state: (champion?.id === team.id ? 'champion' : isLive ? 'live' : out ? 'out' : 'alive') as TeamState,
      wins: swissRow ? swissRow.wins : row.wins,
      losses: swissRow ? swissRow.losses : row.losses,
      gameWins: row.gameWins,
      gameLosses: row.gameLosses,
      byes: swissRow ? swissRow.byes : row.byes,
      reached: (out ? knockout!.match.roundName : furthest?.roundName) || '',
      form: results.slice(-5).map(result => result.won ? 'W' as const : 'L' as const),
      next: nextMatch ? { match: nextMatch, opponent } : undefined,
      buchholz: swissRow ? swissRow.buchholz : undefined,
      outDepth: out ? depth(knockout!.match) : -1,
    };
  });

  const byRecord = (a: typeof rows[number], b: typeof rows[number]) =>
    b.wins - a.wins || a.losses - b.losses || (b.buchholz ?? 0) - (a.buchholz ?? 0)
    || (b.gameWins - b.gameLosses) - (a.gameWins - a.gameLosses) || b.gameWins - a.gameWins
    || (a.team.seed || 999) - (b.team.seed || 999) || a.team.name.localeCompare(b.team.name);

  let ordered: typeof rows;
  if (elimination) {
    const top = rows.filter(row => row.state === 'champion');
    const still = rows.filter(row => row.state === 'alive' || row.state === 'live').sort(byRecord);
    const gone = rows.filter(row => row.state === 'out').sort((a, b) => b.outDepth - a.outDepth || byRecord(a, b));
    ordered = [...top, ...still, ...gone];
    let position = 0;
    for (let i = 0; i < ordered.length;) {
      const row = ordered[i];
      if (row.state !== 'out') { row.place = ++position; i += 1; continue; }
      let end = i;
      while (end < ordered.length && ordered[end].state === 'out' && ordered[end].outDepth === row.outDepth) end += 1;
      const group = ordered.slice(i, end);
      const first = position + 1, last = position + group.length;
      for (const member of group) { member.place = first; member.placeLabel = group.length > 1 ? `${ordinal(first)}–${ordinal(last)}` : ordinal(first); }
      position = last; i += group.length;
    }
    if (champion) {
      ordered[0].placeLabel = 'Champion';
      const runnerUp = ordered.find(row => row.place === 2 && row.state === 'out');
      if (runnerUp && runnerUp.placeLabel === '2nd') runnerUp.placeLabel = 'Runner-up';
    }
  } else {
    ordered = [...rows].sort(byRecord);
    const finished = !!real.length && played === real.length;
    ordered.forEach((row, i) => {
      const prev = ordered[i - 1];
      row.place = prev && byRecord(prev, row) === 0 ? prev.place : i + 1;
    });
    if (finished && ordered[0]) { ordered[0].state = 'champion'; champion = ordered[0].team; }
    ordered.forEach(row => { row.placeLabel = row.state === 'champion' ? 'Champion' : finished ? ordinal(row.place) : ''; });
  }

  return {
    format, elimination, total: real.length, played, live, champion, signature,
    rows: ordered.map(({ outDepth: _drop, ...row }) => row),
  };
}
