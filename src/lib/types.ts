/**
 * ArenaHub Data Types & Contracts
 */

export type UserRole = 'user' | 'admin' | 'spectator' | 'player' | 'moderator' | 'organizer' | 'school-admin' | 'facilitator';

export type UserStatus = 'active' | 'suspended' | 'banned';

export interface User {
  /** False only when an admin revoked this student's guest invite QR. */
  spectatorInviteApproved?: boolean;
  /** From the profile; synced from Firebase Auth when the person signs in. */
  emailVerified?: boolean;
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  collegeId: string;
  collegeName: string;
  avatarInitials: string;
  joinedDate: string;
  /** Sign-up time in milliseconds, when the profile has one. */
  joinedAt?: number;
  suspendedUntil?: string;
}

export interface College {
  id: string;
  code: string;
  name: string;
  dean?: string;
  color: string;
  teamsCount: number;
  stats: {
    wins: number;
    losses: number;
    gameWins: number;
    gameLosses: number;
    status: 'Upper SF' | 'Lower R2' | 'Eliminated' | 'Active';
  };
}

export interface Player {
  id: string;
  name: string;
  ign: string;
  role: string;
  collegeId: string;
  studentId?: string;
  /** Random public id shared by one student's entries in every roster (see lib/playerHistory). Not the student ID. */
  personId?: string;
  isVerified: boolean;
  avatarUrl?: string;
  /** Career high is stored separately from a current-season rank. */
  peakRank?: { tier: string; division?: string; value?: number; unit: 'stars' | 'RR' | 'LP' | 'MMR' | 'RP' | 'Rank XP' };
  yearLevel?: string;
  department?: string;
  program?: string;
  bio?: string;
  samplePortrait?: number;
  isSampleProfile?: boolean;
  rank?: string;
  signatureHero?: string;
  stats?: {
    kda: string;
    winRate: string;
    matchesPlayed: number;
    record?: string;
    totalKills?: number;
    totalDeaths?: number;
    totalAssists?: number;
    palaroAppearances?: number;
  };
}

export interface Team {
  gameMode?: 'br' | 'mp';
  id: string;
  name: string;
  collegeId: string;
  collegeCode: string;
  gameId: string;
  seed: number;
  winRate: number;
  record: string;
  players: Player[];
  isBye?: boolean;
}

export type TournamentFormat = 'single-elimination' | 'double-elimination' | 'round-robin' | 'swiss';
export const MATCH_FORMATS = ['Bo1', 'Bo3', 'Bo5', 'Bo7'] as const;
export type MatchFormat = typeof MATCH_FORMATS[number];

export function seriesGameCount(format: MatchFormat): number {
  return Number(format.slice(2));
}

export function seriesWinsNeeded(format: MatchFormat): number {
  return Math.ceil(seriesGameCount(format) / 2);
}

export interface Tournament {
  id: string;
  title: string;
  subtitle: string;
  gameId: string;
  gameName: string;
  format: TournamentFormat;
  matchFormat: MatchFormat;
  status: 'live' | 'upcoming' | 'completed';
  startDate: string;
  endDate: string;
  collegesCount: number;
  bannerImage: string;
  isFeatured: boolean;
  currentStage: string;
}

export interface MatchScore {
  team1Score: number;
  team2Score: number;
  team1?: number;
  team2?: number;
  gameScores?: Array<{ team1: number; team2: number }>;
}

export interface MatchMVP {
  playerName: string;
  ign: string;
  role: string;
  teamCode: string;
  collegeName?: string;
  kda?: string;
  heroOrAgent?: string;
  statsHighlight?: string;
}

export interface PlayerMatchStats {
  playerId?: string;
  playerName?: string;
  ign?: string;
  role?: string;
  teamCode?: string;
  kills: number;
  deaths: number;
  assists: number;
  cs?: number;
  gold?: string;
  damage?: string;
}

export interface MatchTimelineEvent {
  time: string;
  text: string;
  team?: string;
  type?: 'first-blood' | 'tower' | 'lord' | 'objective' | 'ace' | string;
  title?: string;
}

export interface Match {
  gameMode?: 'br' | 'mp';
  id: string;
  matchNumber: string;
  tournamentId: string;
  gameId: string;
  round: number;
  roundName: string;
  bracketType: 'upper' | 'lower' | 'final';
  team1?: Team;
  team2?: Team;
  score: MatchScore;
  status: 'upcoming' | 'pre-match' | 'live' | 'completed' | 'alert';
  matchFormat: MatchFormat;
  scheduledTime: string;
  /** Planned end ("HH:MM") the organizer set. Optional; without it, screens show an estimate from lib/matchTiming. */
  scheduledEndTime?: string;
  scheduledDate: string;
  organizerName: string;
  streamUrl?: string;
  /** Public watch links only. Encoder URLs and stream keys never belong here. */
  broadcastLinks?: import('./streamUtils').BroadcastLink[];
  streamTitle?: string;
  /** The picture viewers see on the match card: the stream's own frame (YouTube), the game artwork, or an uploaded image. */
  thumbnail?: { source: 'stream' | 'artwork' | 'custom'; url?: string };
  /** Anti stream-sniping delay the organizer chose (seconds, 0 = none). The video itself is delayed in OBS; ArenaHub holds the score back by the same amount. */
  broadcastDelaySeconds?: number;
  liveTime?: string; // e.g. "G2 · 08:42"
  winnerId?: string;
  nextMatchId?: string;
  sources?: Array<{ matchId: string; result: 'winner' | 'loser' } | null>;
  conditionalReset?: boolean;
  inactive?: boolean;
  tournamentFormat?: TournamentFormat;
  /** Swiss only: how many rounds the event has. Rounds are paired one at a time (lib/formats/swiss.ts). */
  swissRounds?: number;
  timelineEvents?: MatchTimelineEvent[];
  mvp?: MatchMVP | string;
  statGames?: Record<string, { playerStats: NonNullable<Match['playerStats']>; notes: string }>;
  playerStats?: Record<string, { kills: number; deaths: number; assists: number; [key: string]: any }>;
  /** Present on a Battle Royale lobby game shown in schedules and Match center (see lobbyMatches). It has no team1/team2. */
  lobby?: { eventId: string; squads: number; winner?: string; teams?: Team[] };
}

export interface GameCategory {
  id: string;
  name: string;
}

export interface GameTitle {
  id: string;
  name: string;
  registeredTeams: number;
  visibility: 'Show everywhere' | 'Tournaments only' | 'Hidden';
  bannerImage: string;
  category: string;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userInitials: string;
  userRole: UserRole;
  text: string;
  timestamp: string;
  sentAt?: number;
  isMuted?: boolean;
  isFlagged?: boolean;
}

export interface ContentReport {
  shared?: boolean;
  sourceMessageId?: string;
  id: string;
  type: 'HARASSMENT' | 'SPAM / SCAM' | 'STOLEN CONTENT' | 'MISINFORMATION';
  contentType: 'Chat message' | 'Post' | 'Highlight' | 'Comment';
  contentSnippet: string;
  reportedBy: string;
  postedBy: string;
  timeAgo: string;
  flagCount: number;
  status: 'open' | 'resolved';
  /** Report time in milliseconds (shared reports). */
  createdAt?: number;
}

export interface AuditLogItem {
  id: string;
  actor: string;
  action: string;
  timestamp: string;
  /** Milliseconds, for sorting and grouping by day. */
  at?: number;
}

export interface AIParsedBracketParams {
  game: string;
  format: string;
  seeding: string;
  constraint: string;
  teamsCount: number;
  matchFormat: MatchFormat;
  finalMatchFormat?: MatchFormat;
}

export interface BracketDraft {
  appearance?: import('./bracketAppearance').BracketAppearance;
  /** Public roster hydration, also used by Battle Royale squads without head-to-head matches. */
  rosterTeams?: Team[];
  gameId?: string;
  id: string;
  title: string;
  gameName: string;
  format: string;
  teamsCount: number;
  matchFormat: string;
  seedingRule: string;
  /** The season this event belongs to, such as "Palaro 2025". Older brackets have none; see seasonOf. */
  season?: string;
  matches: Match[];
  teams: ExtractedTeam[];
  parsedParams: AIParsedBracketParams;
  rawPrompt: string;
  createdAt: string;
  /** Drafts only: when the organizer last saved it (ms, from the server). Not stored inside the draft. */
  savedAt?: number;
  /** Drafts only: when this was the live bracket for its game and a newer one replaced it (ms). Publishing it again brings back its teams, results and schedule. */
  replacedAt?: number;
  status: 'draft' | 'published' | 'saved';
  /** Seeded for local testing and excluded from player leaderboards. */
  demo?: boolean;
  /** Battle Royale placement scoring. Present only for lobby events, which have no head-to-head matches. */
  placement?: import('./formats/placement').PlacementEvent;
}

export interface ExtractedTeam {
  id?: string;
  name: string;
  college?: string;
  seed?: number;
}

export interface SchoolSettings {
  schoolName: string;
  schoolCode: string;
  domain: string;
  brandAccent: string;
  adminAccent: string;
  palaroYear: number;
}
