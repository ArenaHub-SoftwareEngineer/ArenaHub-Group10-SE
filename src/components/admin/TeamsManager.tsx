// Admin Teams page. One crest per college; tap it to open that college:
//   - a 3D medallion of its logo with a Change logo button (one upload is used in every game, same field as Bracket Studio),
//   - a tab per game the college plays, each with that game's team name and roster status,
//   - the players for the chosen game, edited in place: photo, full name, in-game name, role and school email.
// Teams come from the published brackets, so there is nothing to type twice.
// The user Teams page uses the same design with readOnly: no logo, rename, squad or player edits, public roster only.
// Seasons: "This season" is the published brackets. Each past season (archived brackets, grouped by their season label)
// opens the same crest grid, view-only for everyone, with that season's champions on top.
import React, { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import type { BracketDraft, Team } from '../../lib/types';
import { bracketTeams, type PrivateRosterDoc } from '../../lib/data/tournamentDocs';
import { linkPlayerHistory, readPrivateRoster, saveTeamRoster } from '../../lib/data/teamRosterStore';
import { buildPlayerHistory, historyOf, type HistoryEntry } from '../../lib/playerHistory';
import { firestoreService } from '../../lib/firestore';
import { isFirebaseConfigured } from '../../lib/firebase';
import { CAMPUS_DOMAIN } from '../../lib/institution';
import { INSTITUTION_COLLEGES } from '../../lib/colleges';
import { prepareTeamImage, preparePlayerPhoto, TEAM_IMAGE_TYPES } from '../../lib/teamImage';
import { blankRows, emptyRow, gameRoles, maxPlayersFor, nextRole, rosterProblem, rosterStatus, rowsFromRosters, startersFor, type RosterRow } from '../../lib/teamRoster';
import { errorMessage } from '../../lib/errors';
import { bracketArt } from '../common/TournamentPicker';
import { TeamCrest } from '../three/TeamCrest';
import { PlayerRoster } from '../spectator/PlayerRoster';
import { useArchivedBrackets } from '../../lib/data/useArchivedBrackets';
import { groupSeasons, seasonOf, NO_SEASON } from '../../lib/seasons';
import { championOf } from '../../lib/champion';
import { isRetiredGame } from '../../lib/gameRanks';
import { ArrowLeft, Camera, Check, Crown, Edit2, ExternalLink, History, LoaderCircle, Plus, Search, Trash2, Upload, Users as UsersIcon, X } from '../ui/Icons';
import { squadHasResults } from '../../lib/teamEdits';
import { Req } from '../ui/Req';
import { Modal } from '../ui/Modal';
import { HallOfChampions } from '../common/HallOfChampions';
import { championGame } from '../../lib/champion';
import { HALL_GAME_LABEL } from '../../lib/hallOfFame';
import { workspaceHref } from '../../lib/navigation';
import { useToast } from '../ui/Toast';
import './adminPoster.css';
import './teamsManager.css';

const codeOf = (team: Pick<Team, 'collegeCode'>) => (team.collegeCode || '').trim().toUpperCase();
const byName = (a: Team, b: Team) => a.name.localeCompare(b.name);
const FALLBACK_COLOR = '#ff6600';
const DISCARD = 'Discard the player changes you have not saved?';

type Status = 'empty' | 'partial' | 'ready';
interface GameEntry { event: BracketDraft; team: Team; status: Status }
interface College {
  key: string; code: string; name: string; teamName: string; color: string; logo?: string;
  /** Where a logo upload goes. Battle Royale squads cannot carry a badge, so this is a bracket game's team. */
  logoTarget?: { bracketId: string; teamId: string };
  games: GameEntry[];
}

/** The name a college uses most across its games ("CA Blueprints"), so the crest shows one name. */
function commonName(teams: Team[]) {
  const counts = new Map<string, number>();
  for (const team of teams) counts.set(team.name, (counts.get(team.name) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || '';
}

function buildColleges(events: BracketDraft[], pendingLogos: Record<string, string>): College[] {
  // Bracket games first; Battle Royale squads last.
  const ordered = [...events].sort((a, b) => Number(!!a.placement) - Number(!!b.placement));
  const groups = new Map<string, { code: string; entries: GameEntry[]; logo?: string; logoTarget?: College['logoTarget'] }>();
  for (const event of ordered) for (const team of bracketTeams(event).sort(byName)) {
    const code = codeOf(team);
    const key = code || `team:${team.id}`;
    const group = groups.get(key) || { code: code || team.name.slice(0, 3).toUpperCase(), entries: [] };
    if (group.entries.some(entry => entry.event.id === event.id)) continue;
    group.entries.push({ event, team, status: rosterStatus(team.players?.length || 0, event) });
    const image = event.appearance?.teams?.[team.id]?.image;
    if (image && !group.logo) group.logo = image;
    if (!event.placement && !group.logoTarget) group.logoTarget = { bracketId: event.id, teamId: team.id };
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, group]) => {
    const college = INSTITUTION_COLLEGES.find(c => c.code.toUpperCase() === group.code);
    return {
      key, code: group.code, name: college?.name || group.entries[0].team.name,
      teamName: commonName(group.entries.map(entry => entry.team)), color: college?.color || FALLBACK_COLOR,
      // A pending '' means the logo was just removed.
      logo: key in pendingLogos ? pendingLogos[key] || undefined : group.logo, logoTarget: group.logoTarget, games: group.entries,
    };
  }).sort((a, b) => a.code.localeCompare(b.code));
}

const gameLabel = (event: BracketDraft) => event.gameName || event.title;
const readyCount = (college: College) => college.games.filter(game => game.status === 'ready').length;
const playerCount = (college: College) => college.games.reduce((sum, game) => sum + (game.team.players?.length || 0), 0);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** One filter key per game: the four event games by name, a custom game by its title. */
const gameKey = (event: BracketDraft) => { const game = championGame(event); return game === 'other' ? `other:${gameLabel(event)}` : game; };

export function TeamsManager({ events: currentEvents, readOnly: viewer = false }: { events: BracketDraft[]; readOnly?: boolean }) {
  const archived = useArchivedBrackets();
  // Viewers never see Battle Royale on public pages; nobody sees retired games.
  const pastSeasons = useMemo(() => groupSeasons(archived.brackets.filter(event => !isRetiredGame(event) && !(viewer && event.placement))), [archived.brackets, viewer]);
  const [seasonName, setSeasonName] = useState<string | null>(null);
  const past = pastSeasons.find(season => season.name === seasonName);
  const events = past ? past.events : currentEvents;
  // Past seasons are a record, so they are view-only for staff too.
  const readOnly = viewer || !!past;
  const currentSeason = useMemo(() => {
    const counts = new Map<string, number>();
    for (const event of currentEvents) counts.set(seasonOf(event), (counts.get(seasonOf(event)) || 0) + 1);
    const name = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return name === NO_SEASON ? undefined : name;
  }, [currentEvents]);
  const champions = useMemo(() => events.map(event => ({ event, champion: championOf(event) })).filter(entry => entry.champion), [events]);
  // One student's events across every season, linked by their public history id.
  const history = useMemo(() => buildPlayerHistory([...currentEvents, ...pastSeasons.flatMap(season => season.events)], new Set(currentEvents.map(event => event.id))), [currentEvents, pastSeasons]);
  const [linking, setLinking] = useState(false);
  async function linkHistory() {
    if (linking) return;
    setLinking(true);
    try {
      const done = await linkPlayerHistory([...currentEvents, ...archived.brackets].map(event => event.id));
      showToast(done.players ? `Linked ${plural(done.players, 'player')} by student ID${done.events ? ` · updated ${plural(done.events, 'event')}` : ''}.` : 'No player has a student ID yet. Add them in each team\u2019s players.');
    } catch (problem) { showToast(errorMessage(problem, 'Player history could not be linked.'), 'error'); }
    finally { setLinking(false); }
  }
  const { showToast } = useToast();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [pendingLogos, setPendingLogos] = useState<Record<string, string>>({});
  const colleges = useMemo(() => buildColleges(events, pendingLogos), [events, pendingLogos]);
  const open = colleges.find(college => college.key === openKey);
  const rosters = colleges.reduce((sum, college) => sum + college.games.length, 0);
  const ready = colleges.reduce((sum, college) => sum + readyCount(college), 0);
  const logos = colleges.filter(college => college.logo).length;
  const players = colleges.reduce((sum, college) => sum + playerCount(college), 0);
  const needPlayers = colleges.filter(college => readyCount(college) < college.games.length).length;
  const noLogo = colleges.length - logos;
  // Teams first; the Hall of champions is one tab away instead of pushing the crests below the fold.
  const [view, setView] = useState<'teams' | 'hall'>('teams');
  const [query, setQuery] = useState('');
  const [gameFilter, setGameFilter] = useState('all');
  const [need, setNeed] = useState<'all' | 'players' | 'logo'>('all');
  const gameOptions = useMemo(() => {
    const options = new Map<string, { key: string; label: string; count: number }>();
    for (const college of colleges) for (const entry of college.games) {
      const key = gameKey(entry.event);
      const option = options.get(key) || { key, label: eventLabel(entry.event), count: 0 };
      option.count += 1;
      options.set(key, option);
    }
    // MLBB, Dota 2, CODM Multiplayer, CODM Battle Royale, then any custom game, like every other page.
    const order = (key: string) => { const index = ['mlbb', 'dota2', 'codm-mp', 'codm-br'].indexOf(key); return index === -1 ? 9 : index; };
    return [...options.values()].sort((a, b) => order(a.key) - order(b.key) || a.label.localeCompare(b.label));
  }, [colleges]);
  const shown = colleges.filter(college => {
    const text = query.trim().toLowerCase();
    if (text && ![college.teamName, college.code, college.name].some(value => value.toLowerCase().includes(text))) return false;
    if (gameFilter !== 'all' && !college.games.some(entry => gameKey(entry.event) === gameFilter)) return false;
    if (need === 'players' && readyCount(college) >= college.games.length) return false;
    if (need === 'logo' && college.logo) return false;
    return true;
  });
  const [adding, setAdding] = useState(false);
  // The hall reads every bracket the page knows, so finished ones from any season fill their year.
  const hallEvents = useMemo(() => [...currentEvents, ...archived.brackets].filter(event => !isRetiredGame(event)), [currentEvents, archived.brackets]);
  const currentLogos = useMemo(() => Object.fromEntries(buildColleges(currentEvents, pendingLogos).map(college => [college.code, college.logo])), [currentEvents, pendingLogos]);

  // Once the published brackets carry the new logo, stop overriding them (a later Bracket Studio change wins).
  useEffect(() => { setPendingLogos({}); }, [events]);
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior }); }, [openKey]);
  const pickSeason = (name: string | null) => { setSeasonName(name); setOpenKey(null); };
  const seasonBar = pastSeasons.length > 0 && <div className="ah-chips tm-seasons" role="group" aria-label="Season">
    <button type="button" className="ah-chip" aria-pressed={!past} onClick={() => pickSeason(null)}>This season{currentSeason ? ` · ${currentSeason}` : ''}</button>
    {pastSeasons.map(season => <button key={season.name} type="button" className="ah-chip" aria-pressed={past?.name === season.name} onClick={() => pickSeason(season.name)}>{season.name}</button>)}
  </div>;

  async function uploadLogo(college: College, file: File) {
    if (!college.logoTarget) throw new Error('Add this college to a bracket game first. Battle Royale squads use the logo from a bracket game.');
    const image = await prepareTeamImage(file);
    await firestoreService.saveTeamLogo(college.logoTarget.bracketId, college.logoTarget.teamId, image);
    setPendingLogos(current => ({ ...current, [college.key]: image }));
    showToast(`${college.code} logo saved for every game.`);
  }

  async function removeLogo(college: College) {
    if (!college.logoTarget) throw new Error('This college has no bracket game to remove the logo from.');
    await firestoreService.saveTeamLogo(college.logoTarget.bracketId, college.logoTarget.teamId, undefined);
    setPendingLogos(current => ({ ...current, [college.key]: '' }));
    showToast(`${college.code} logo removed from every game.`);
  }

  return <div className="teams-page adp module-page">
    <LayoutGroup>
      {!events.length ? <>
        <header className="adp-head"><span className="adp-giant" aria-hidden="true">Teams</span>
          <div className="adp-title"><h2>Teams</h2></div></header>
        {seasonBar}
        <p className="module-notice">{readOnly ? 'No teams yet. Teams appear here once a tournament is published.' : 'Publish a bracket first. Its teams appear here.'}</p>
      </> : open ? <CollegeView key={open.key} college={open} readOnly={readOnly} history={history} onBack={() => setOpenKey(null)} onUploadLogo={uploadLogo} onRemoveLogo={removeLogo} />
        : <>
          <header className="adp-head">
            <span className="adp-giant" aria-hidden="true">Teams</span>
            <div className="adp-title">
              <h2><span className="adp-count">{colleges.length}</span> <span className="is-thin">teams</span></h2>
              <p>{readOnly ? 'Click a crest to see the team’s players in every game.' : 'Click a crest to add players, a logo or a new team name.'}</p>
            </div>
            {!readOnly && <div className="adp-head-actions">
              <button type="button" className="arena-outline" disabled={linking || !archived.loaded} onClick={() => void linkHistory()}
                title="Links each player's rosters across seasons by student ID. Rosters saved from now on link by themselves.">
                {linking ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <History size={16} aria-hidden="true" />} Link player history</button>
              <button type="button" className="arena-primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Add team</button>
            </div>}
          </header>
          {seasonBar}
          {past && <p className="tm-season-note">{past.name} · a past season. Teams, players and results are kept as they were when it ended.</p>}

          <ul className="tm-stats" aria-label="Teams summary">
            {readOnly ? <>
              <li className="is-brand"><b>{colleges.length}</b><span>Teams</span><small>one per college</small></li>
              <li className="is-info"><b>{rosters}</b><span>Game teams</span><small>across {plural(gameOptions.length, 'game')}</small></li>
              <li className="is-violet"><b>{players}</b><span>Players</span><small>on every roster</small></li>
            </> : <>
              <li><button type="button" className={needPlayers ? 'is-warning' : 'is-success'} aria-pressed={need === 'players'} disabled={!needPlayers && need !== 'players'}
                onClick={() => setNeed(need === 'players' ? 'all' : 'players')}
                title="Full roster: at least 5 players (4 in Battle Royale) entered for that game.">
                <b>{needPlayers || <Check size={34} strokeWidth={3.5} aria-hidden="true" />}</b>
                <span>{needPlayers ? 'Need players' : 'All rosters full'}</span>
                <small>{need === 'players' ? 'Showing only these · click to show all' : `${ready} of ${rosters} game rosters full`}</small>
              </button></li>
              <li><button type="button" className={noLogo ? 'is-warning' : 'is-success'} aria-pressed={need === 'logo'} disabled={!noLogo && need !== 'logo'}
                onClick={() => setNeed(need === 'logo' ? 'all' : 'logo')}>
                <b>{noLogo || <Check size={34} strokeWidth={3.5} aria-hidden="true" />}</b>
                <span>{noLogo ? 'No logo yet' : 'All have a logo'}</span>
                <small>{need === 'logo' ? 'Showing only these · click to show all' : `${logos} of ${colleges.length} have one`}</small>
              </button></li>
              <li className="is-violet"><b>{players}</b><span>Players</span><small>in {plural(rosters, 'game team')}</small></li>
            </>}
          </ul>

          <div className="ah-tabs tm-tabs" role="tablist" aria-label="Teams page">
            <button type="button" role="tab" aria-selected={view === 'teams'} onClick={() => setView('teams')}>
              <UsersIcon size={16} aria-hidden="true" /> Teams <span className="ah-chip-count">{colleges.length}</span></button>
            {(!past || champions.length > 0) && <button type="button" role="tab" aria-selected={view === 'hall'} onClick={() => setView('hall')}>
              <Crown size={16} aria-hidden="true" /> Hall of champions</button>}
          </div>

          {view === 'hall' && !past && <HallOfChampions events={hallEvents} logos={currentLogos} readOnly={viewer} />}
          {view === 'hall' && past && champions.length > 0 && <section className="tm-champs" aria-labelledby="tm-champs-title">
            <h3 id="tm-champs-title" className="tm-champs-title"><Crown size={16} aria-hidden="true" /> {past ? `${past.name} champions` : 'Champions'}</h3>
            <ul>
              {champions.map(({ event, champion }) => <li key={event.id} className="tm-champ" style={{ '--crest': champion!.color } as CSSProperties}>
                {bracketArt(event) && <img className="tm-champ-art" src={bracketArt(event)} alt="" />}
                <span className={`tm-champ-badge${champion!.logo ? '' : ' is-empty'}`} aria-hidden="true">
                  {champion!.logo ? <img src={champion!.logo} alt="" /> : <b>{champion!.collegeCode || champion!.name.slice(0, 3).toUpperCase()}</b>}
                </span>
                <span className="tm-champ-text">
                  <small>{gameLabel(event)}</small>
                  <strong>{champion!.name}</strong>
                  <span>{champion!.detail}{champion!.runnerUp && !champion!.detail.includes(champion!.runnerUp) ? ` · Runner-up ${champion!.runnerUp}` : ''}</span>
                </span>
              </li>)}
            </ul>
          </section>}
          {adding && <AddTeam events={events} onClose={() => setAdding(false)} />}
          {view === 'teams' && <>
            <div className="tm-toolbar">
              <label className="page-search">
                <Search size={16} aria-hidden="true" />
                <input type="search" aria-label="Search teams" value={query} onChange={event => setQuery(event.target.value)} placeholder="Team name or college" />
              </label>
              {gameOptions.length > 1 && <div className="ah-chips" role="group" aria-label="Game">
                <button type="button" className="ah-chip" aria-pressed={gameFilter === 'all'} onClick={() => setGameFilter('all')}>All games</button>
                {gameOptions.map(option => <button key={option.key} type="button" className="ah-chip" aria-pressed={gameFilter === option.key} onClick={() => setGameFilter(option.key)}>
                  {option.label} <span className="ah-chip-count">{option.count}</span></button>)}
              </div>}
            </div>
            {shown.length ? <ul className="tm-grid" aria-label="Teams">
              {shown.map((college, index) => <li key={college.key} style={{ '--i': index } as CSSProperties}>
                <CrestCard college={college} readOnly={readOnly} onOpen={() => setOpenKey(college.key)} />
              </li>)}
            </ul> : <p className="adp-empty tm-none">No team matches. <button type="button" className="arena-outline arena-sm" onClick={() => { setQuery(''); setGameFilter('all'); setNeed('all'); }}>Show all teams</button></p>}
          </>}
        </>}
    </LayoutGroup>
  </div>;
}

/** A big crest: tilts toward the pointer, a light follows it, and a shine sweeps across now and then. */
function CrestCard({ college, readOnly, onOpen }: { college: College; readOnly: boolean; onOpen: () => void }) {
  const card = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();
  const done = readyCount(college);
  const move = (e: React.PointerEvent) => {
    const el = card.current;
    if (!el || reduced || e.pointerType !== 'mouse') return;
    const box = el.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height;
    el.style.setProperty('--rx', `${(0.5 - y) * 14}deg`);
    el.style.setProperty('--ry', `${(x - 0.5) * 18}deg`);
    el.style.setProperty('--mx', `${x * 100}%`);
    el.style.setProperty('--my', `${y * 100}%`);
  };
  const leave = () => { const el = card.current; if (el) { el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); } };
  return <button ref={card} type="button" className="tm-card" style={{ '--crest': college.color } as CSSProperties}
    onPointerMove={move} onPointerLeave={leave} onClick={onOpen}
    aria-label={readOnly ? `${college.teamName}, ${college.name}. Plays ${plural(college.games.length, 'game')}. Open`
      : `${college.teamName}, ${college.name}. Full rosters in ${done} of ${college.games.length} games. Open`}>
    <span className="tm-card-glare" aria-hidden="true" />
    <motion.span layoutId={`crest-${college.key}`} className={`tm-badge${college.logo ? '' : ' is-empty'}`} aria-hidden="true">
      {college.logo ? <img src={college.logo} alt="" draggable={false} /> : <b>{college.code}</b>}
      <i className="tm-badge-shine" />
    </motion.span>
    <span className="tm-card-name" aria-hidden="true">
      <strong>{college.teamName}</strong>
      <small>{college.code}{college.logo || readOnly ? '' : ' · No logo yet'}</small>
    </span>
    <span className={`tm-card-status ${readOnly ? '' : done === college.games.length ? 'is-ready' : 'is-missing'}`} aria-hidden="true">
      {readOnly ? `${plural(college.games.length, 'game')} · ${plural(playerCount(college), 'player')}`
        : done === college.games.length ? (done === 1 ? 'Roster full' : `All ${done} rosters full`) : `${done} of ${plural(college.games.length, 'roster')} full`}
    </span>
    <span className="tm-card-games" aria-hidden="true">
      {college.games.map(game => <span key={game.event.id} className={`tm-game-dot is-${readOnly ? 'ready' : game.status}`} title={gameLabel(game.event)}>
        {bracketArt(game.event) ? <img src={bracketArt(game.event)} alt="" /> : null}
      </span>)}
    </span>
  </button>;
}

function CollegeView({ college, readOnly, history, onBack, onUploadLogo, onRemoveLogo }: {
  college: College; readOnly: boolean; history: Map<string, HistoryEntry[]>; onBack: () => void; onUploadLogo: (college: College, file: File) => Promise<void>;
  onRemoveLogo: (college: College) => Promise<void>;
}) {
  // Staff land on the first game still missing players; viewers land on the first game.
  const [gameId, setGameId] = useState(() => (readOnly ? college.games[0] : college.games.find(game => game.status !== 'ready') || college.games[0]).event.id);
  const [dirty, setDirty] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [spinKey, setSpinKey] = useState(0);
  const [renaming, setRenaming] = useState(false);
  const tabs = useRef<HTMLDivElement>(null);
  const game = college.games.find(entry => entry.event.id === gameId) || college.games[0];
  const guard = (then: () => void) => { if (!dirty || window.confirm(DISCARD)) { setDirty(false); then(); } };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if ((e.target as HTMLElement)?.closest('input, select, textarea')) return;
      guard(onBack);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function changeLogo(file?: File) {
    if (!file || logoBusy) return;
    setLogoBusy(true); setLogoError('');
    try { await onUploadLogo(college, file); setSpinKey(key => key + 1); }
    catch (problem) { setLogoError(errorMessage(problem, 'The logo could not be saved.')); }
    finally { setLogoBusy(false); }
  }

  async function removeLogo() {
    if (logoBusy || !window.confirm(`Remove the ${college.code} logo from every game?`)) return;
    setLogoBusy(true); setLogoError('');
    try { await onRemoveLogo(college); }
    catch (problem) { setLogoError(errorMessage(problem, 'The logo could not be removed.')); }
    finally { setLogoBusy(false); }
  }

  const pick = (id: string) => guard(() => setGameId(id));
  const keyMove = (e: React.KeyboardEvent, index: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = college.games[(index + step + college.games.length) % college.games.length];
    pick(next.event.id);
    tabs.current?.querySelector<HTMLButtonElement>(`[data-game="${CSS.escape(next.event.id)}"]`)?.focus();
  };

  return <div className="tm-detail" style={{ '--crest': college.color } as CSSProperties}>
    <button type="button" className="arena-outline arena-sm tm-back" onClick={() => guard(onBack)}><ArrowLeft size={16} aria-hidden="true" /> All teams</button>

    <section className="tm-hero" aria-labelledby="tm-hero-name">
      <motion.div layoutId={`crest-${college.key}`} className="tm-hero-crest">
        <TeamCrest logo={college.logo} monogram={college.code} color={college.color} spinKey={spinKey} />
      </motion.div>
      <div className="tm-hero-text">
        <span className="tm-hero-college">{college.name}</span>
        {readOnly ? <h2 id="tm-hero-name">{college.teamName}</h2>
          : renaming ? <RenameTeam college={college} onDone={() => setRenaming(false)} />
          : <div className="tm-hero-name-row">
            <h2 id="tm-hero-name">{college.teamName}</h2>
            <button type="button" className="arena-outline arena-sm" onClick={() => guard(() => setRenaming(true))}><Edit2 size={14} aria-hidden="true" /> Rename</button>
          </div>}
        {readOnly ? <p className="tm-hero-stat"><strong>{college.games.length}</strong> {college.games.length === 1 ? 'game' : 'games'} · {plural(playerCount(college), 'player')}</p>
          : <p className="tm-hero-stat" title="Full roster: at least 5 players (4 in Battle Royale) entered for that game."><strong>{readyCount(college)}</strong>/{college.games.length} games with a full roster</p>}
        {!readOnly && <div className="tm-hero-actions">
          <label className={`arena-outline tm-logo-button${logoBusy ? ' is-busy' : ''}`} title={college.logoTarget ? undefined : 'Battle Royale squads use the logo from a bracket game.'}>
            {logoBusy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />}
            {logoBusy ? 'Saving logo' : college.logo ? 'Change logo' : 'Add logo'}
            <input type="file" accept={TEAM_IMAGE_TYPES} disabled={logoBusy || !college.logoTarget}
              onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void changeLogo(file); }} />
          </label>
          {college.logo && <button type="button" className="arena-outline tm-logo-remove" disabled={logoBusy || !college.logoTarget} onClick={() => void removeLogo()}>
            <Trash2 size={16} aria-hidden="true" /> Remove logo
          </button>}
          <span className="tm-hero-hint">Used in every game · PNG with a clear background looks best</span>
        </div>}
        {logoError && <p className="field-error" role="alert">{logoError}</p>}
      </div>
    </section>

    <div ref={tabs} className="tm-games" role="tablist" aria-label="Games">
      {college.games.map((entry, index) => {
        const selected = entry.event.id === game.event.id;
        const art = bracketArt(entry.event);
        const players = entry.team.players?.length || 0;
        return <button key={entry.event.id} type="button" role="tab" data-game={entry.event.id} id={`tm-tab-${entry.event.id}`}
          aria-selected={selected} aria-controls="tm-roster" tabIndex={selected ? 0 : -1}
          className={`tm-game is-${readOnly ? 'view' : entry.status}`} onClick={() => pick(entry.event.id)} onKeyDown={e => keyMove(e, index)}>
          {art && <img className="tm-game-art" src={art} alt="" />}
          <span className="tm-game-text">
            <strong>{gameLabel(entry.event)}</strong>
            <small>{entry.team.name}</small>
          </span>
          <span className="tm-game-status">{!readOnly && entry.status === 'ready' ? <Check size={13} aria-hidden="true" /> : null}{players ? `${players} players` : 'No players'}</span>
        </button>;
      })}
    </div>

    <section id="tm-roster" role="tabpanel" aria-labelledby={`tm-tab-${game.event.id}`} className="tm-roster">
      {readOnly ? <PlayerRoster key={`${game.event.id}:${game.team.id}`} team={game.team} history={history} /> : <>
        {game.event.placement && <RemoveSquad event={game.event} team={game.team} onRemoved={college.games.length === 1 ? onBack : () => setGameId(college.games.find(entry => entry.event.id !== game.event.id)!.event.id)} />}
        <RosterEditor key={`${game.event.id}:${game.team.id}`} event={game.event} team={game.team} history={history} onDirty={setDirty} />
      </>}
    </section>
  </div>;
}

function RosterEditor({ event, team, history, onDirty }: { event: BracketDraft; team: Team; history: Map<string, HistoryEntry[]>; onDirty: (dirty: boolean) => void }) {
  const { showToast } = useToast();
  const [rows, setRows] = useState<RosterRow[] | null>(null);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState('');
  const roles = gameRoles(event);
  const max = maxPlayersFor(event);
  const dirty = !!rows && JSON.stringify(rows) !== saved;

  useEffect(() => {
    let live = true;
    const publicPlayers = (team.players || []).map(p => ({ id: p.id, ign: p.ign, role: p.role, isVerified: p.isVerified, avatarUrl: p.avatarUrl }));
    const fill = (secret: PrivateRosterDoc) => {
      if (!live) return;
      const next = publicPlayers.length ? rowsFromRosters(publicPlayers, secret.teams?.[team.id]?.players) : blankRows(team.id, event);
      setRows(next); setSaved(JSON.stringify(next));
    };
    if (!isFirebaseConfigured) fill({ teams: {} });
    else readPrivateRoster(event.id).then(fill, problem => { if (live) { setError(errorMessage(problem, 'The private roster could not be loaded.')); fill({ teams: {} }); } });
    return () => { live = false; };
  }, [event.id, team.id]);

  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (id: string, patch: Partial<RosterRow>) => { setError(''); setRows(current => current && current.map(row => row.id === id ? { ...row, ...patch } : row)); };

  async function choosePhoto(id: string, file?: File) {
    if (!file) return;
    setPhotoBusy(id);
    try { change(id, { photo: await preparePlayerPhoto(file) }); }
    catch (problem) { setError(errorMessage(problem, 'The photo could not be added.')); }
    finally { setPhotoBusy(''); }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!rows) return;
    const problem = rosterProblem(rows, event);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try {
      const stored = await saveTeamRoster(event.id, team, rows);
      setRows(stored); setSaved(JSON.stringify(stored)); showToast(`${team.name} players saved.`);
    }
    catch (failure) { setError(errorMessage(failure, 'The players could not be saved.')); }
    finally { setBusy(false); }
  }

  if (!rows) return <p className="teams-loading"><LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> Loading players</p>;
  return <form className="tm-form" onSubmit={save} noValidate>
    <div className="tm-roster-head">
      <h3>{team.name}</h3>
      <p>{startersFor(event)} starters · up to {max - startersFor(event)} substitutes</p>
    </div>
    <fieldset disabled={busy} className="tm-players">
      <legend className="sr-only">Players</legend>
      {rows.map((row, index) => <div key={row.id} className="tm-player" style={{ '--i': index } as CSSProperties}>
        <label className="tm-photo" title="Photo">
          {photoBusy === row.id ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
            : row.photo ? <img src={row.photo} alt="" /> : <><Camera size={18} aria-hidden="true" /><span>Photo</span></>}
          <input type="file" accept={TEAM_IMAGE_TYPES} aria-label={`Photo for player ${index + 1}`}
            onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void choosePhoto(row.id, file); }} />
        </label>
        <div className="tm-player-fields">
          <label><Req>Full name</Req><input aria-required="true" value={row.fullName} maxLength={100} autoComplete="off" onChange={e => change(row.id, { fullName: e.target.value })} /></label>
          <label><Req>In-game name</Req><input aria-required="true" value={row.ign} maxLength={40} autoComplete="off" onChange={e => change(row.id, { ign: e.target.value })} /></label>
          <label><Req>Role</Req><select aria-required="true" value={row.role} onChange={e => change(row.id, { role: e.target.value })}>
            {(roles.includes(row.role) ? roles : [row.role, ...roles]).map(role => <option key={role}>{role}</option>)}
          </select></label>
          <label><span>School email <small>optional</small></span><input type="email" value={row.schoolEmail} maxLength={120} autoComplete="off" placeholder={`name@${CAMPUS_DOMAIN}`} onChange={e => change(row.id, { schoolEmail: e.target.value })} /></label>
          <label><span>Student ID <small>optional</small></span><input value={row.studentId || ''} maxLength={30} autoComplete="off" placeholder="2021-01234" onChange={e => change(row.id, { studentId: e.target.value })} /></label>
          <LinkedNote row={row} history={history} eventId={event.id} />
        </div>
        <button type="button" className="quiet-icon-button tm-remove" aria-label={`Remove player ${index + 1}`} onClick={() => setRows(current => current && current.filter(r => r.id !== row.id))}><X size={16} /></button>
      </div>)}
      {rows.length < max && <button type="button" className="tm-add" onClick={() => setRows(current => current && [...current, emptyRow(team.id, current, nextRole(current, event))])}>
        <Plus size={18} aria-hidden="true" /> Add player
      </button>}
    </fieldset>
    {error && <p className="field-error" role="alert">{error}</p>}
    <div className={`tm-savebar${dirty ? ' is-dirty' : ''}`}>
      <span>{busy ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved'}</span>
      {dirty && !busy && <button type="button" className="arena-outline arena-sm" onClick={() => { setRows(JSON.parse(saved)); setError(''); }}>Discard</button>}
      <button className="arena-primary arena-sm" disabled={busy || !!photoBusy || !dirty}>{busy ? 'Saving…' : 'Save players'}</button>
    </div>
  </form>;
}

/** Under a saved player with a student ID: how many other events the same student played. */
function LinkedNote({ row, history, eventId }: { row: RosterRow; history: Map<string, HistoryEntry[]>; eventId: string }) {
  if (!row.personId) return null;
  const other = historyOf(history, row).filter(entry => entry.bracketId !== eventId);
  return <p className="tm-linked"><History size={13} aria-hidden="true" /> {other.length
    ? `Same player in ${other.length === 1 ? '1 other event' : `${other.length} other events`}: ${[...new Set(other.map(entry => entry.season))].join(', ')}`
    : 'Linked by student ID · no other events yet'}</p>;
}

/** Rename the college's team. By default every game gets the new name; ids stay, so results and players stay. */
function RenameTeam({ college, onDone }: { college: College; onDone: () => void }) {
  const { showToast } = useToast();
  const [name, setName] = useState(college.teamName);
  const [everyGame, setEveryGame] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const first = college.games.find(entry => entry.team.name === college.teamName) || college.games[0];
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (name.trim() === college.teamName) { onDone(); return; }
    setBusy(true); setError('');
    try {
      await firestoreService.renameTeam(first.event.id, first.team.id, name, everyGame);
      showToast(`Renamed to ${name.trim()}${everyGame && college.games.length > 1 ? ` in ${college.games.length} games` : ''}.`);
      onDone();
    } catch (problem) { setError(errorMessage(problem, 'The team was not renamed.')); setBusy(false); }
  };
  return <form className="tm-rename" onSubmit={save}>
    <label><Req>Team name</Req><input required minLength={2} maxLength={60} autoFocus value={name} onChange={e => setName(e.target.value)} /></label>
    {college.games.length > 1 && <label className="tm-rename-every"><input type="checkbox" checked={everyGame} onChange={e => setEveryGame(e.target.checked)} /> Use in all {college.games.length} games</label>}
    <div className="tm-rename-actions">
      <button type="button" className="arena-outline arena-sm" disabled={busy} onClick={onDone}>Cancel</button>
      <button className="arena-primary arena-sm" disabled={busy || name.trim().length < 2}>{busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} Save name</button>
    </div>
    {error && <p className="field-error" role="alert">{error}</p>}
  </form>;
}

/** Battle Royale only: take a squad out of the lobby while it has no results. */
function RemoveSquad({ event, team, onRemoved }: { event: BracketDraft; team: Team; onRemoved: () => void }) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const locked = squadHasResults(event, team.id);
  const remove = async () => {
    if (busy || !window.confirm(`Remove ${team.name} from ${event.title}?`)) return;
    setBusy(true);
    try { await firestoreService.removeLobbySquad(event.id, team.id); showToast(`${team.name} removed from the lobby.`); onRemoved(); }
    catch (problem) { showToast(errorMessage(problem, 'The squad was not removed.'), 'error'); setBusy(false); }
  };
  return <div className="tm-squad-bar">
    <span>{locked ? 'Has results, so it stays in the lobby.' : 'In the Battle Royale lobby.'}</span>
    <button type="button" className="arena-outline arena-sm arena-danger-text" disabled={busy || locked} onClick={() => void remove()}>
      {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />} Remove from lobby
    </button>
  </div>;
}

const eventLabel = (event: BracketDraft) => { const game = championGame(event); return game === 'other' ? gameLabel(event) : HALL_GAME_LABEL[game]; };

/**
 * Add a team, as a pop-up. Pick the game first:
 *   - Battle Royale lobby: pick a college that is not in it yet and name the team; it is added straight away.
 *   - Bracket games (MLBB, Dota 2, CODM Multiplayer): teams are part of the draw, so the pop-up opens that bracket's editor.
 */
function AddTeam({ events, onClose }: { events: BracketDraft[]; onClose: () => void }) {
  const { showToast } = useToast();
  const ordered = useMemo(() => [...events].sort((a, b) => Number(!a.placement) - Number(!b.placement) || eventLabel(a).localeCompare(eventLabel(b))), [events]);
  const [eventId, setEventId] = useState(ordered[0].id);
  const event = ordered.find(entry => entry.id === eventId) || ordered[0];
  const lobby = event.placement;
  const taken = new Set((lobby?.teams || []).map(team => team.collegeCode.toUpperCase()));
  const open = INSTITUTION_COLLEGES.filter(college => !taken.has(college.code.toUpperCase()));
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const full = (lobby?.teams.length || 0) >= 25;
  const chosen = open.some(college => college.code === code) ? code : '';
  const teamsIn = (entry: BracketDraft) => entry.placement ? entry.placement.teams.length : bracketTeams(entry).length;

  const pickGame = (id: string) => { setEventId(id); setCode(''); setError(''); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !lobby) return;
    if (!chosen) { setError('Pick the college.'); return; }
    if (name.trim().length < 2) { setError('Enter the team name.'); return; }
    setBusy(true); setError('');
    try { await firestoreService.addLobbySquad(event.id, { name, collegeCode: chosen }); showToast(`${name.trim()} added. Open it to enter the players.`); onClose(); }
    catch (problem) { setError(errorMessage(problem, 'The team was not added.')); setBusy(false); }
  };
  const openBracket = () => { onClose(); window.location.hash = workspaceHref('admin', 'bracket-studio', { editBracket: event.id }); };

  return <Modal open title="Add a team" description="Pick the game first." icon={<Plus size={20} />} onClose={onClose} busy={busy} className="tm-add-dialog">
    <div className="tm-add-games" role="radiogroup" aria-label="Game">
      {ordered.map(entry => <button key={entry.id} type="button" role="radio" aria-checked={entry.id === event.id}
        className={`tm-add-game${entry.id === event.id ? ' is-on' : ''}`} onClick={() => pickGame(entry.id)}>
        {bracketArt(entry) && <img src={bracketArt(entry)} alt="" />}
        <span><strong>{eventLabel(entry)}</strong><small>{plural(teamsIn(entry), 'team')}</small></span>
      </button>)}
    </div>

    {lobby ? !open.length ? <div className="tm-add-done">
      <Check size={20} aria-hidden="true" />
      <p><strong>All {INSTITUTION_COLLEGES.length} colleges already have a {eventLabel(event)} team.</strong> Open a team on the Teams page to change its players or name.</p>
    </div> : full ? <div className="tm-add-done"><p><strong>This lobby is full (25 teams).</strong> Remove a team without results to make room.</p></div>
      : <form className="tm-add-form" onSubmit={save} noValidate>
        <p className="tm-add-count">{taken.size} of {INSTITUTION_COLLEGES.length} colleges have a team. {plural(open.length, 'college')} left:</p>
        <fieldset className="tm-add-colleges">
          <legend><Req>College</Req></legend>
          <div role="radiogroup" aria-label="College">
            {open.map(college => <button key={college.code} type="button" role="radio" aria-checked={chosen === college.code}
              className={`tm-add-college${chosen === college.code ? ' is-on' : ''}`} style={{ '--crest': college.color } as CSSProperties}
              onClick={() => { setCode(college.code); setError(''); if (!name.trim()) setName(`${college.code} Squad`); }}>
              <b>{college.code}</b><small>{college.name}</small>
            </button>)}
          </div>
        </fieldset>
        <label className="tm-add-name"><Req>Team name</Req>
          <input required minLength={2} maxLength={60} value={name} autoComplete="off" onChange={e => { setName(e.target.value); setError(''); }} placeholder={chosen ? `${chosen} Squad` : 'Pick a college first'} /></label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="arena-outline" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="arena-primary" disabled={busy || !chosen || name.trim().length < 2}>{busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />} Add team</button>
        </div>
      </form>
      : <div className="tm-add-bracket">
        <p><strong>{eventLabel(event)} teams are part of the bracket draw.</strong> Add or swap them in the bracket, then press Update live.</p>
        <div className="dialog-actions">
          <button type="button" className="arena-outline" onClick={onClose}>Cancel</button>
          <button type="button" className="arena-primary" onClick={openBracket}><ExternalLink size={16} aria-hidden="true" /> Open the {eventLabel(event)} bracket</button>
        </div>
      </div>}
  </Modal>;
}
