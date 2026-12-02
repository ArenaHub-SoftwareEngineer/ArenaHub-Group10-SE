import {
  CalendarDays, Flag, Gamepad2, GitBranch, HelpCircle, History, Home, LayoutDashboard, PlaySquare, Radio,
  Settings2, ShieldCheck, Sparkles, Trophy, UserRound, Users,
} from './Icons';

/**
 * One icon per page, used by both the staff (admin) and viewer (arena) sidebars, the phone tab bar and
 * the page search, so a page never changes its icon when someone switches sides.
 * Teams = a group of people; Users (staff only) = one account; Fair play = a shield with a tick.
 */
export const NAV_ICON = {
  home: Home,
  overview: LayoutDashboard,
  watch: PlaySquare,
  schedule: CalendarDays,
  brackets: GitBranch,
  standings: Trophy,
  teams: Users,
  broadcast: Radio,
  users: UserRound,
  games: Gamepad2,
  reports: Flag,
  logs: History,
  fairPlay: ShieldCheck,
  assistant: Sparkles,
  help: HelpCircle,
  settings: Settings2,
} as const;
