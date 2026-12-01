import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { bracketScheduleLabel } from '../../lib/calendar';
import { firestoreService } from '../../lib/firestore';
import { matchName } from '../../lib/matchName';
import { workspaceHref } from '../../lib/navigation';
import { publicationGameKey } from '../../lib/bracketPublication';
import { isWatchableLiveMatch, matchBroadcasts } from '../../lib/streamUtils';
import type { BracketDraft, GameTitle, Match, User } from '../../lib/types';
import { BroadcastSetupGuide } from '../common/BroadcastSetupGuide';
import { GAME_ARTWORK } from '../common/GameArtworkTiles';
import { matchTitle } from '../common/MatchPicker';
import { bracketArt } from '../common/TournamentPicker';
import { TournamentBracketCanvas } from '../spectator/TournamentBracketCanvas';
import { ConfirmModal } from '../ui/ConfirmModal';
import { CalendarDays, Gamepad2, Link2, PauseCircle, Radio, XCircle } from '../ui/Icons';
import { BroadcastBeacon } from '../three/BroadcastBeacon';
import { countdown, startsAt } from '../../lib/adminInsights';
import { useNow } from './SystemLog';
import { useCalm } from '../../lib/useCalm';
import './adminPoster.css';
import './broadcast/broadcastDesk.css';
import { useToast } from '../ui/Toast';
import { BroadcastWizard } from './broadcast/BroadcastWizard';
import { AdminBroadcastMonitor } from './broadcast/AdminBroadcastMonitor';
import { readBroadcastPosition, saveBroadcastPosition } from './broadcast/broadcastDraft';
const ACTIONS = {
  pause: { title: 'Pause this broadcast?', label: 'Pause broadcast', status: 'pre-match' },
  end: { title: 'End this broadcast?', label: 'End broadcast', status: 'completed' },
  disconnect: { title: 'Disconnect this stream?', label: 'Disconnect', status: null },
} as const;
type Action = keyof typeof ACTIONS;

const gameOf = (bracket: BracketDraft) => {
  const key = publicationGameKey(bracket);
  return GAME_ARTWORK.find(game => `game-${game.id}` === key)?.id ?? key;
};

export function AdminLiveStreamManager({ userId, currentUser, brackets, games, initialBracketId, initialMatchId }: {
  userId: string;
  currentUser: User;
  brackets: BracketDraft[];
  games: GameTitle[];
  initialBracketId?: string | null;
  initialMatchId?: string | null;
}) {
  const { showToast } = useToast();
  const entry = initialBracketId || initialMatchId ? JSON.stringify([initialBracketId, initialMatchId]) : null;
  const [remembered] = useState(() => {
    const saved = readBroadcastPosition(userId);
    return !entry || saved?.entry === entry ? saved : undefined;
  });
  const [gameId, setGameId] = useState(remembered?.gameId || '');
  const [bracketId, setBracketId] = useState(remembered?.scope || initialBracketId || '');
  const [matchId, setMatchId] = useState(remembered?.matchId || initialMatchId || '');
  const [editorOpen, setEditorOpen] = useState(remembered ? remembered.step === 3 : Boolean(initialMatchId));
  const [guideOpen, setGuideOpen] = useState(false);
  const [pending, setPending] = useState<{ action: Action; id: string }>();

  const groups = useMemo(() => {
    const byGame = new Map<string, BracketDraft[]>();
    for (const bracket of brackets) {
      const game = gameOf(bracket);
      const group = byGame.get(game) ?? [];
      group.push(bracket);
      byGame.set(game, group);
    }
    return byGame;
  }, [brackets]);
  const allMatches = brackets.flatMap(bracket => bracket.matches);
  const rememberedBracket = brackets.find(bracket => bracket.id === bracketId)
    ?? brackets.find(bracket => bracket.matches.some(match => match.id === matchId));
  const activeGame = gameId || (rememberedBracket ? gameOf(rememberedBracket) : '');
  const gameBrackets = groups.get(activeGame) ?? [];
  const bracket = gameBrackets.find(bracket => bracket.id === bracketId) ?? gameBrackets[0];
  const rounds = useMemo(() => bracket ? [bracket.matches] : [], [bracket]);
  const selected = bracket?.matches.find(match => match.id === matchId);
  const artwork = (bracket: BracketDraft) => bracketArt(bracket)
    || games.find(game => (bracket.gameId !== 'game-custom' && game.id === bracket.gameId) || game.name.trim().toLowerCase() === bracket.gameName.trim().toLowerCase())?.bannerImage;
  const liveCount = allMatches.filter(isWatchableLiveMatch).length;
  const confirmation = pending && ACTIONS[pending.action];
  const target = pending && allMatches.find(match => match.id === pending.id);

  useEffect(() => {
    saveBroadcastPosition(userId, { entry, scope: bracket?.id || bracketId, gameId: activeGame, matchId, step: editorOpen ? 3 : activeGame ? 2 : 1 });
  }, [userId, entry, bracket?.id, bracketId, activeGame, matchId, editorOpen]);

  function selectGame(id: string) {
    if (id === activeGame) return;
    setGameId(id);
    setBracketId('');
    setMatchId('');
    setEditorOpen(false);
  }

  async function runAction() {
    if (!target || !confirmation) throw new Error('Choose an available match.');
    if (confirmation.status) await firestoreService.setMatchStatus(target.id, confirmation.status);
    else await firestoreService.removeMatchStream(target.id);
    setPending(undefined);
    showToast(`${matchName(target)} updated.`, 'success');
  }

  const request = (action: Action) => selected && setPending({ action, id: selected.id });
  const linked = selected && matchBroadcasts(selected).length > 0;
  const calm = useCalm();
  const now = useNow(30_000);
  const isReal = (match: Match) => Boolean(match.team1 && match.team2) && ![match.team1, match.team2].some(team => team?.isBye || team?.name === 'BYE');
  const onAir = brackets.flatMap(item => item.matches.filter(match => match.status === 'live' && isReal(match)).map(match => ({ bracket: item, match })));
  const nextUp = brackets.flatMap(item => item.matches.filter(match => ['upcoming', 'pre-match'].includes(match.status) && isReal(match)).map(match => ({ bracket: item, match, at: startsAt(match) ?? Infinity })))
    .filter(entry => entry.at !== Infinity && entry.at > now - 3_600_000).sort((a, b) => a.at - b.at)[0];
  const beacon = onAir.some(({ match }) => isWatchableLiveMatch(match)) ? 'live' : onAir.length || nextUp ? 'ready' : 'idle';
  const gameStats = (id: string) => {
    const matches = (groups.get(id) ?? []).flatMap(item => item.matches).filter(isReal);
    return { total: matches.length, live: matches.filter(match => match.status === 'live').length, linked: matches.filter(match => matchBroadcasts(match).length > 0).length };
  };
  const gameCards = [
    ...GAME_ARTWORK.map(game => ({ id: game.id, name: game.name, image: game.image as string | undefined })),
    ...[...groups].filter(([id]) => !GAME_ARTWORK.some(game => game.id === id)).map(([id, entries]) => ({ id, name: entries[0].gameName, image: artwork(entries[0]) })),
  ];
  /** Jumps to a match: picks its game and bracket, then opens its setup (or only scrolls to the monitor). */
  function focusMatch(target: { bracket: BracketDraft; match: Match }, openEditor: boolean) {
    setGameId(gameOf(target.bracket));
    setBracketId(target.bracket.id);
    setMatchId(target.match.id);
    setEditorOpen(openEditor);
    if (!openEditor) window.setTimeout(() => document.querySelector('.bw-monitor')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' }), 80);
  }

  return <div className="desk broadcast-desk adp bd">
    <header className="adp-head">
      <span className="adp-giant" aria-hidden="true">On air</span>
      <div className="adp-title">
        <h1>Broadcast <span className="is-thin">desk</span></h1>
        <p className={`bd-summary${liveCount ? ' is-live' : ''}`}><i aria-hidden="true" />{liveCount ? `${liveCount} ${liveCount === 1 ? 'match' : 'matches'} on air` : 'Nothing on air right now'}</p>
      </div>
      <div className="adp-head-actions">
        <button type="button" className="arena-outline" onClick={() => setGuideOpen(true)}>Setup guide</button>
      </div>
    </header>

    <section className={`bd-hero is-${beacon}`} aria-label="On air now">
      <div className="bd-beacon">
        <BroadcastBeacon mode={beacon} />
        <p className="bd-beacon-count"><strong>{onAir.length}</strong><span>{onAir.length === 1 ? 'match live' : 'matches live'}</span></p>
      </div>
      <div className="bd-onair">
        {onAir.length ? <ul>
          {onAir.map((entry, i) => {
            const watchable = isWatchableLiveMatch(entry.match);
            const art = artwork(entry.bracket);
            return <motion.li key={entry.match.id} initial={calm ? false : { opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.07, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}>
              <article className={`bd-live${watchable ? ' is-on' : ' is-off'}`}>
                {art && <img className="bd-live-art" src={art} alt="" />}
                <div className="bd-live-top">
                  <span className="bd-badge-live"><i />Live</span>
                  <span className={`bd-state${watchable ? ' is-on' : ' is-off'}`}>{watchable ? 'On air' : 'No broadcast link'}</span>
                </div>
                <div className="bd-live-text">
                  <small>{entry.bracket.gameName} · {entry.match.roundName}</small>
                  <strong>{matchTitle(entry.match)}</strong>
                  <span className="bd-live-score">{entry.match.score.team1Score}<i>–</i>{entry.match.score.team2Score}</span>
                </div>
                <div className="bd-live-actions">
                  <button type="button" className="arena-primary" onClick={() => focusMatch(entry, true)}><Link2 size={16} aria-hidden="true" />{watchable ? 'Manage broadcast' : 'Add the link'}</button>
                  {watchable && <button type="button" className="arena-outline bd-glass" onClick={() => focusMatch(entry, false)}><Radio size={16} aria-hidden="true" />Monitor and chat</button>}
                </div>
              </article>
            </motion.li>;
          })}
        </ul> : <div className="bd-quiet">
          <strong>Nothing on air.</strong>
          {nextUp ? <>
            <p>Next match: <b>{matchTitle(nextUp.match)}</b> · {nextUp.bracket.gameName} · {countdown(nextUp.at, now)}</p>
            <button type="button" className="arena-primary" onClick={() => focusMatch(nextUp, true)}><CalendarDays size={16} aria-hidden="true" />Set up its broadcast</button>
          </> : <p>Pick a game and a match below to set up a broadcast.</p>}
        </div>}
      </div>
    </section>

    <section className="bd-chapter" aria-labelledby="broadcast-games-title">
      <header className="bd-chapter-head"><div><p className="bd-label"><span>01</span>Every published game</p><h2 id="broadcast-games-title">Pick a <span className="is-brand">game</span></h2></div></header>
      <div className="bd-games" role="group" aria-label="Broadcast games">
        {gameCards.map((game, i) => {
          const stats = gameStats(game.id);
          const has = groups.has(game.id);
          return <motion.button key={game.id} type="button" className="bd-game" aria-pressed={activeGame === game.id} onClick={() => selectGame(game.id)}
            initial={calm ? false : { opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 + i * 0.06, duration: 0.55, ease: [0.16, 1, 0.3, 1] }}>
            <span className="bd-game-art">{game.image ? <img src={game.image} alt="" /> : <Gamepad2 size={32} aria-hidden="true" />}</span>
            <span className="bd-game-text">
              <strong>{game.name}</strong>
              <small>{has ? `${stats.total} matches · ${stats.linked} with a link` : 'No published bracket'}</small>
            </span>
            {stats.live > 0 && <span className="bd-game-live"><i />{stats.live} live</span>}
          </motion.button>;
        })}
      </div>
    </section>

    {activeGame && <section className="bd-chapter broadcast-bracket" aria-labelledby="published-broadcast-title">
      <header className="bd-chapter-head">
        <div><p className="bd-label"><span>02</span>Tap a match to set up or change its broadcast</p>
          <h2 id="published-broadcast-title">{bracket?.title || 'Published bracket'}</h2></div>
        {gameBrackets.length > 1 && <label className="bw-field">Tournament<select value={bracket?.id} onChange={event => {
          setBracketId(event.target.value);
          setMatchId('');
          setEditorOpen(false);
        }}>{gameBrackets.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}
      </header>
      {bracket?.matches.length ? <div className="bd-board"><TournamentBracketCanvas key={bracket.id} rounds={rounds} appearance={bracket.appearance} onSelectMatch={match => {
        setBracketId(bracket.id);
        setMatchId(match.id);
        setEditorOpen(true);
      }} broadcast={{ selectedMatchId: matchId, schedule: bracketScheduleLabel }} /></div>
        : <p className="adp-empty">{bracket ? 'This published bracket has no matches yet.' : 'Publish a bracket for this game to set up a broadcast.'}</p>}
    </section>}

    <BroadcastSetupGuide open={guideOpen} onClose={() => setGuideOpen(false)} />
    {selected && bracket && <>
      <BroadcastWizard key={selected.id} userId={userId} selected={selected} artwork={artwork(bracket)} open={editorOpen}
        bracketTitle={bracket.title} onClose={() => setEditorOpen(false)}
        onConnect={input => firestoreService.publishMatchBroadcast(selected.id, input)}>
        {(linked || selected.status === 'live') && <details className="bw-controls" open>
          <summary>Match controls</summary>
          <div className="desk-controls" role="toolbar" aria-label="Broadcast controls">
            {selected.status === 'live' && <>
              <button type="button" className="desk-control is-warn" onClick={() => request('pause')}><PauseCircle size={18} /> Pause</button>
              <button type="button" className="desk-control is-danger" onClick={() => request('end')}><XCircle size={18} /> End broadcast</button>
            </>}
            {linked && <button type="button" className="desk-control is-subtle-danger" onClick={() => request('disconnect')}><Link2 size={18} /> Disconnect</button>}
            <a className="desk-link" href={workspaceHref('admin', 'schedule', { bracket: bracket.id })}>Manage schedule</a>
          </div>
        </details>}

      </BroadcastWizard>
      {/* Admin broadcast monitor: shown below the wizard when match is on-air */}
      <AdminBroadcastMonitor match={selected} currentUser={currentUser} />
    </>}
    <ConfirmModal isOpen={Boolean(pending)} title={confirmation?.title || ''} confirmLabel={confirmation?.label || ''}
      description={target ? `${matchName(target)} · ${matchTitle(target)}${pending?.action === 'end' ? '. Save the final score first.' : ''}` : ''}
      isDestructive={pending?.action === 'end' || pending?.action === 'disconnect'} onConfirm={runAction} onCancel={() => setPending(undefined)} />
  </div>;
}
