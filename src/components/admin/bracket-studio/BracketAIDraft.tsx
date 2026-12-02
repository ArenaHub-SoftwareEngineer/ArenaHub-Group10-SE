// Bracket from a prompt: the organizer describes the event, Arena AI reads it into parameters (or asks
// what is missing), and the organizer confirms before anything is built. The server model reads the
// prompt when it is available; the offline parser applies the same checks otherwise.
//
// Two columns on wide screens: the conversation (newest at the bottom, composer under it) and a 3D stage in the
// game's colours that follows along: idle, reading (a scan sweep), review (team count in poster type over a
// bracket assembling) and built (the bracket forging, then the opening matchups of the draw).
// Little text: each Arena AI turn shows four progress pills (Read, Settings, Teams, Build) instead of a step list,
// and the settings are chips. Questions come with one-click answers.
// Stays mounted while another build mode is open (it renders nothing), so the conversation survives tab switches.
import React, { useState, useRef, useEffect } from 'react';
import type { BracketDraft, Match } from '../../../lib/types';
import { BracketForge } from '../../three/BracketForge';
import { StudioPreview } from '../../three/StudioPreview';
import { aiService, OFFLINE_DRAFT_SOURCE } from '../../../lib/ai';
import { BRACKET_GAMES, UNASSIGNED_BRACKET_GAME, type BracketRequest } from '../../../lib/bracketRequest';
import { CHAMPION_THEMES, championGame } from '../../../lib/champion';
import { useToast } from '../../ui/Toast';
import { applyMatchSchedules, parseStreamSchedule, splitBracketSchedule } from '../../../lib/streamSchedule';
import { Req } from '../../ui/Req';
import type { GenerationFeedbackData } from '../BracketGenerationFeedbackModal';
import { MAX_BRACKET_TEAMS } from '../../../lib/bracketUtils';
import { AlertTriangle, ArrowDown, ArrowUp, Check, LoaderCircle, RotateCcw, Sparkles, X } from '../../ui/Icons';
import { errorMessage } from '../../../lib/errors';
import { assertUniqueTeamNames } from '../../../lib/teamNames';
import { isRandomDraw } from '../../../lib/fairDraw';
import '../adminPoster.css';
import './aiDraft.css';

interface BracketAIDraftProps {
  hidden: boolean;
  onDraft: (draft: BracketDraft) => void;
  onFeedback: (feedback: GenerationFeedbackData) => void;
}

/** Short label on the chip, full prompt put in the box. */
const EXAMPLES: Array<[string, string]> = [
  ['13-team MLBB', 'Create a 13-team MLBB single-elimination bracket with Bo3 matches.'],
  ['11-team Dota 2, Bo5 final', 'Create an 11-team Dota 2 single-elimination bracket with a Bo5 final.'],
  ['24-team CODM double elim', 'Create a 24-team CODM Multiplayer double-elimination bracket with Bo3 matches and a Bo5 final.'],
];

type StepState = 'done' | 'active' | 'input' | 'error' | 'idle';
/** `label` is one word on the pill; `detail` is its tooltip and screen-reader text. */
interface Step { label: string; detail?: string; state: StepState }
interface Built { teams: number; matches: number; rounds: number; byes: number; format: string; game: string; draft: Match[] }
interface Turn {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  steps?: Step[];
  ms?: number;
  tone?: 'question' | 'review' | 'built' | 'info' | 'error';
  options?: string[];
  editPrompt?: string;
  built?: Built;
}

const treeSlots = (teams: number) => Math.max(2, Math.pow(2, Math.ceil(Math.log2(Math.max(2, teams)))));
const seconds = (ms?: number) => ms === undefined ? '' : ms < 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`;
const SHORT_GAME: Record<string, string> = {
  'Mobile Legends: Bang Bang': 'MLBB', 'Dota 2': 'Dota 2', 'Call of Duty: Mobile Multiplayer': 'CODM Multiplayer', [UNASSIGNED_BRACKET_GAME]: 'Game at publish',
};
const SHORT_FORMAT: Record<string, string> = { 'Single elimination': 'Single elim', 'Double elimination': 'Double elim', 'Round robin': 'Round robin', Swiss: 'Swiss' };
const pending4 = (first: StepState = 'active'): Step[] => [
  { label: 'Read', state: first }, { label: 'Settings', state: 'idle' }, { label: 'Teams', state: 'idle' }, { label: 'Build', state: 'idle' },
];

/** One chip; `auto` marks a value the prompt did not give. */
function Chip({ children, auto }: { children: React.ReactNode; auto?: boolean }) {
  return <span className={`aid-chip${auto ? ' is-auto' : ''}`} title={auto ? 'Not in your prompt, so ArenaHub picked it. Edit the prompt to change it.' : undefined}>
    {children}{auto && <small aria-label="(picked for you)">auto</small>}
  </span>;
}

/** The parsed settings as chips, the teams as chips, for the organizer to check before building. */
function RequestSummary({ request, source }: { request: BracketRequest; source: string }) {
  const auto = (field: BracketRequest['defaults'][number]) => request.defaults.includes(field);
  const elimination = request.format === 'Single elimination' || request.format === 'Double elimination';
  const unnamed = Math.max(0, request.teamsCount - request.teams.length);
  const [allTeams, setAllTeams] = useState(false);
  const shown = allTeams ? request.teams : request.teams.slice(0, 12);
  const seeding = request.openingMatches?.length ? 'Your matchups' : request.seeding === 'Random draw' ? 'Random draw' : `${request.seeding} (listed order)`;
  return <>
    <p className="aid-confirm-title" title={auto('title') ? 'Not in your prompt' : undefined}>{request.title}</p>
    <div className="aid-chips" aria-label="Settings">
      <Chip>{SHORT_GAME[request.game] ?? request.game}</Chip>
      <Chip auto={auto('format')}>{SHORT_FORMAT[request.format] ?? request.format}</Chip>
      <Chip auto={auto('matchFormat')}>{request.matchFormat}</Chip>
      {elimination && <Chip auto={auto('finalMatchFormat')}>{request.finalMatchFormat} final</Chip>}
      <Chip auto={auto('seeding')}>{seeding}</Chip>
    </div>
    {request.openingMatches?.length ? <details className="aid-matchups" open>
      <summary>Opening matchups</summary>
      <ol>{request.openingMatches.map(match => <li key={match.number}>
        <span>Match {match.number}</span><strong>{match.teams[0]} <span>vs</span> {match.teams[1]}</strong>
      </li>)}</ol>
    </details> : request.teams.length > 0 && <ul className="aid-team-chips" aria-label={request.generatedNames ? 'Generated team names' : 'Teams'}>
      {shown.map((team, index) => <li key={team.name} style={{ '--i': index } as React.CSSProperties}>
        <b aria-hidden="true">{(team.college || team.name).replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).map(word => word[0]).join('').slice(0, 3).toUpperCase()}</b>{team.name}
      </li>)}
      {request.teams.length > shown.length && <li><button type="button" className="aid-more" onClick={() => setAllTeams(true)}>+{request.teams.length - shown.length} more</button></li>}
    </ul>}
    {unnamed > 0 && <p className="aid-note">{unnamed} open {unnamed === 1 ? 'slot' : 'slots'} to name on the canvas</p>}
    {request.constraints.length > 0 && <p className="aid-note" title="Noted from your prompt. Adjust the pairings on the canvas.">Noted: {request.constraints.join('; ')}</p>}
    <p className="aid-source">Read by {source === OFFLINE_DRAFT_SOURCE ? 'the offline engine' : source}</p>
  </>;
}

/** Four pills: Read, Settings, Teams, Build. The detail of each is its tooltip. */
function StepPills({ steps, working, ms }: { steps: Step[]; working: boolean; ms?: number }) {
  const icon = (state: StepState) => state === 'done' ? <Check size={11} strokeWidth={3} />
    : state === 'active' ? <LoaderCircle size={11} className="animate-spin" />
    : state === 'error' ? <X size={11} strokeWidth={3} />
    : state === 'input' ? <span aria-hidden="true">?</span> : null;
  return <div className="aid-pills">
    <ol aria-label={working ? 'Working' : 'Progress'}>
      {steps.map((step, index) => <li key={`${step.label}-${index}`} className={`is-${step.state}`} title={step.detail} style={{ '--i': index } as React.CSSProperties}>
        <span className="aid-pill-dot" aria-hidden="true">{icon(step.state)}</span>
        {step.label}
        <span className="sr-only">: {({ done: 'done', active: 'in progress', input: 'waiting for you', error: 'failed', idle: 'not started' } as const)[step.state]}{step.detail ? `. ${step.detail}` : ''}</span>
      </li>)}
    </ol>
    {ms !== undefined && <span className="aid-pills-time">{seconds(ms)}</span>}
  </div>;
}

/** A long prompt shows three lines until opened. */
function UserBubble({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 220 || text.split('\n').length > 3;
  return <div className={`aid-user${long && !open ? ' is-clamped' : ''}`}>
    <p>{text}</p>
    {long && <button type="button" className="aid-more" aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? 'Less' : 'More'}</button>}
  </div>;
}

type StagePhase = 'idle' | 'reading' | 'question' | 'review' | 'built';

/**
 * The right-hand stage: the game's art, a 3D bracket in its colours and one big number in poster type.
 * Decorative 3D (hidden from assistive technology); the words on it repeat what the conversation says.
 */
function AiStage({ phase, request, built, draft }: { phase: StagePhase; request?: BracketRequest; built?: Built; draft?: BracketDraft }) {
  const game = championGame({ gameName: request?.game ?? '', gameId: undefined, placement: undefined });
  const theme = CHAMPION_THEMES[request && request.game !== UNASSIGNED_BRACKET_GAME ? game : 'other'];
  const teams = built?.teams ?? request?.teamsCount ?? 8;
  const openers = draft ? draft.matches.filter(match => match.round === 1 && match.bracketType !== 'lower' && !match.inactive && match.team1 && match.team2 && !match.team1.isBye && !match.team2.isBye) : [];
  return <aside className={`aid-stage is-${phase}`} style={{ '--a': theme.primary, '--b': theme.secondary } as React.CSSProperties} aria-label="Bracket preview">
    {theme.art && <img key={theme.art} className="aid-stage-art" src={theme.art} alt="" />}
    {phase === 'built' && built
      ? <div className="aid-stage-3d"><BracketForge matches={built.draft} /></div>
      : <StudioPreview kind="bracket" teams={Math.min(16, teams)} primary={theme.primary} secondary={theme.secondary}
          playKey={`${phase}:${game}:${teams}`} className="aid-stage-3d" />}
    {phase === 'reading' && <span className="aid-stage-scan" aria-hidden="true" />}

    <div className="aid-stage-poster" key={`${phase}:${teams}`}>
      {phase === 'idle' && <>
        <small>Bracket AI</small>
        <h3>Type it. <span className="is-thin">Get a bracket.</span></h3>
      </>}
      {phase === 'reading' && <>
        <small>Arena AI</small>
        <h3>Reading <span className="is-thin">your prompt</span></h3>
      </>}
      {phase === 'question' && <>
        <small>Arena AI</small>
        <h3>One <span className="is-thin">question</span></h3>
      </>}
      {(phase === 'review' || phase === 'built') && request && <>
        <small>{SHORT_GAME[request.game] ?? request.game} · {SHORT_FORMAT[request.format] ?? request.format}</small>
        <h3><span className="adp-count">{teams}</span> Teams {built && <span className="is-thin">· {built.matches} matches</span>}</h3>
      </>}
    </div>

    {phase === 'built' && openers.length > 0 && <div className="aid-stage-draw" key={draft?.id}>
      <small>Round 1 · this draw</small>
      <ol>{openers.slice(0, 8).map((match, index) => <li key={match.id} style={{ '--i': index } as React.CSSProperties}>
        <span>{match.team1!.name}</span><i>vs</i><span>{match.team2!.name}</span>
      </li>)}</ol>
      {openers.length > 8 && <p>+{openers.length - 8} more on the canvas</p>}
    </div>}
  </aside>;
}

export const BracketAIDraft: React.FC<BracketAIDraftProps> = ({ hidden, onDraft, onFeedback }) => {
  const { showToast } = useToast();
  const [promptText, setPromptText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [turns, setTurns] = useState<Turn[]>([]);
  /** Parsed and waiting for the organizer's confirmation. */
  const [pending, setPending] = useState<{ turnId: string; prompt: string; request: BracketRequest; source: string } | null>(null);
  const lastBuild = useRef<typeof pending>(null);
  const [lastDraft, setLastDraft] = useState<BracketDraft>();
  /** The prompt Arena AI asked a question about; the next message answers it. */
  const [questionFor, setQuestionFor] = useState<string | null>(null);
  const thread = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = thread.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [turns, pending]);

  useEffect(() => {
    if (!isGenerating) return;
    const startedAt = Date.now();
    setElapsed(0);
    const timer = window.setInterval(() => setElapsed(Date.now() - startedAt), 200);
    return () => window.clearInterval(timer);
  }, [isGenerating]);

  const update = (id: string, patch: Partial<Turn>) => setTurns(prev => prev.map(turn => turn.id === id ? { ...turn, ...patch } : turn));

  const send = async (answer?: string) => {
    const rawInput = (answer ?? promptText).trim();
    if (!rawInput || isGenerating) {
      if (!rawInput) { showToast('Describe the event first, for example "16-team Dota 2 single elimination, Bo3".', 'error'); input.current?.focus(); }
      return;
    }
    // An answer to Arena AI's question completes the earlier prompt.
    const prompt = questionFor ? `${questionFor}\n${rawInput}` : rawInput;
    const bracketPrompt = splitBracketSchedule(prompt).bracket;
    const turnId = `a-${Date.now()}`;
    const started = performance.now();
    setTurns(prev => [...prev, { id: `u-${Date.now()}`, sender: 'user', text: rawInput }, { id: turnId, sender: 'assistant', text: '', steps: pending4() }]);
    setPromptText('');
    setIsGenerating(true);
    setPending(null);

    try {
      const result = await aiService.readBracketPrompt(bracketPrompt);
      if (result.kind === 'generation-unavailable') throw new Error(result.text);
      const ms = performance.now() - started;
      const read: Step = { label: 'Read', detail: `Read by ${result.source === OFFLINE_DRAFT_SOURCE ? 'the offline rules engine' : result.source}`, state: 'done' };
      if (result.kind === 'question') {
        setQuestionFor(result.editPrompt ? null : prompt);
        const missingGame = result.missing.includes('game');
        update(turnId, {
          ms, tone: 'question', text: result.text,
          options: result.editPrompt ? undefined : missingGame ? [...BRACKET_GAMES] : ['8 teams', '16 teams', '32 teams'],
          editPrompt: result.editPrompt ? prompt : undefined,
          steps: [read,
            { label: 'Settings', detail: result.editPrompt ? 'A matchup or roster instruction needs a correction' : `Missing: ${result.missing.map(item => item === 'game' ? 'which game' : 'how many teams').join(' and ')}`, state: 'input' },
            { label: 'Teams', state: 'idle' }, { label: 'Build', state: 'idle' }],
        });
      } else if (result.kind === 'battle-royale') {
        setQuestionFor(null);
        update(turnId, { ms, tone: 'info', text: result.text, steps: [read] });
      } else {
        setQuestionFor(null);
        const { request } = result;
        const elimination = request.format === 'Single elimination' || request.format === 'Double elimination';
        const slots = treeSlots(request.teamsCount);
        update(turnId, {
          ms, tone: 'review', text: '',
          steps: [read,
            { label: 'Settings', detail: `${request.game} · ${request.format} · ${request.matchFormat}${elimination ? `, ${request.finalMatchFormat} final` : ''}`, state: 'done' },
            { label: 'Teams', detail: `${request.teamsCount} teams${elimination ? `, ${slots}-slot bracket${slots > request.teamsCount ? `, ${slots - request.teamsCount} BYE${slots - request.teamsCount === 1 ? '' : 's'}` : ''}` : ''}`, state: 'done' },
            { label: 'Build', detail: 'Check the settings, then select Build bracket', state: 'input' }],
        });
        setPending({ turnId, prompt, request, source: result.source });
      }
    } catch (error) {
      update(turnId, { ms: performance.now() - started, tone: 'error', text: errorMessage(error, 'The prompt could not be read. Check your connection and try again.'),
        steps: [{ label: 'Read', detail: 'The request failed', state: 'error' }] });
      setPromptText(rawInput);
    } finally {
      setIsGenerating(false);
    }
  };

  const build = (selection = pending) => {
    if (!selection) return;
    const { request, prompt, turnId } = selection;
    let draft: BracketDraft;
    try { draft = aiService.buildBracket(request, prompt); assertUniqueTeamNames(draft); }
    catch (error) {
      const message = errorMessage(error, 'The bracket could not be built.');
      update(turnId, { tone: 'error', text: message, steps: (turns.find(turn => turn.id === turnId)?.steps || []).map(step => step.state === 'input' ? { ...step, state: 'error' as const, detail: message } : step) });
      showToast(message, 'error');
      return;
    }
    const { schedule } = splitBracketSchedule(prompt);
    let scheduleMessage = '';
    if (schedule) {
      try {
        const updates = parseStreamSchedule(schedule, draft.matches);
        draft = { ...draft, matches: applyMatchSchedules(draft.matches, updates) };
        scheduleMessage = ` ${updates.length} match ${updates.length === 1 ? 'time' : 'times'} added.`;
      } catch (error) {
        scheduleMessage = ` Check Draft schedule: ${errorMessage(error, 'the schedule could not be applied.')}`;
      }
    }
    onDraft(draft);
    lastBuild.current = selection;
    setLastDraft(draft);
    const treeSize = treeSlots(draft.teamsCount);
    const byes = /elimination/i.test(draft.format) ? Math.max(0, treeSize - draft.teamsCount) : 0;
    const playable = draft.matches.filter(match => !match.inactive);
    const rounds = new Set(draft.matches.map(match => `${match.bracketType || 'main'}-${match.round}`)).size;
    const gameDescription = request.game === UNASSIGNED_BRACKET_GAME ? '' : ` for ${request.game}`;
    const explanation = `Built a ${draft.teamsCount}-team ${draft.format} bracket${gameDescription}.${scheduleMessage}`;
    onFeedback({
      source: 'ai', draft, teams: draft.teams, teamCount: draft.teamsCount, treeSize,
      byesCount: byes, format: draft.format, matchFormat: draft.matchFormat || 'Bo3', explanation,
    });
    const turn = turns.find(item => item.id === turnId);
    update(turnId, { tone: 'review', steps: (turn?.steps || []).map(step => step.state === 'input' ? { ...step, detail: 'Confirmed by you', state: 'done' as const } : step) });
    const drawDetail = request.openingMatches?.length ? 'Your numbered matchups'
      : isRandomDraw(draft.seedingRule) ? 'New random draw' : 'Your listed order';
    setTurns(prev => [...prev, {
      id: `b-${Date.now()}`, sender: 'assistant', tone: 'built', text: `Bracket ready.${scheduleMessage}`,
      built: { teams: draft.teamsCount, matches: playable.length, rounds, byes, format: draft.format, game: request.game, draft: draft.matches },
      steps: [
        { label: 'Read', state: 'done' }, { label: 'Settings', state: 'done' },
        { label: 'Teams', detail: drawDetail, state: 'done' },
        { label: 'Build', detail: `${playable.length} matches across ${rounds} rounds. Unsaved until you select Save draft or Publish.`, state: 'done' },
      ],
    }]);
    setPending(null);
    showToast(explanation, 'success');
  };

  const editPrompt = () => {
    if (!pending) return;
    setPromptText(pending.prompt);
    setPending(null);
    input.current?.focus();
  };

  const reset = () => { setTurns([]); setPending(null); setQuestionFor(null); setLastDraft(undefined); lastBuild.current = null; };
  const lastAssistant = [...turns].reverse().find(turn => turn.sender === 'assistant');
  const phase: StagePhase = isGenerating ? 'reading' : pending ? 'review' : lastAssistant?.built ? 'built' : lastAssistant?.tone === 'question' ? 'question' : 'idle';
  const stageRequest = pending?.request ?? (phase === 'built' ? lastBuild.current?.request : undefined);

  if (hidden) return null;
  return (
    <div className="aid">
      <div className="aid-main">
        {turns.length === 0 ? <div className="aid-intro">
          <h3><Sparkles size={18} aria-hidden="true" /> Describe the tournament</h3>
          <p>Game, teams, format. Arena AI fills in the rest.</p>
          <div className="aid-examples" role="group" aria-label="Example prompts">
            {EXAMPLES.map(([label, example]) => <button key={label} type="button" className="ah-chip" title={example}
              onClick={() => { setPromptText(example); input.current?.focus(); }}>{label}</button>)}
          </div>
        </div> : <section className="aid-thread-wrap" aria-label="Bracket assistant conversation">
          <header className="aid-thread-head">
            <span><Sparkles size={14} aria-hidden="true" /> Bracket assistant</span>
            <button type="button" className="chat-text-link" onClick={reset}><RotateCcw size={13} aria-hidden="true" /> New conversation</button>
          </header>
          <div className="aid-thread" ref={thread} aria-live="polite">
            {turns.map(turn => turn.sender === 'user'
              ? <UserBubble key={turn.id} text={turn.text} />
              : <article key={turn.id} className={`aid-turn is-${turn.tone || 'working'}`}>
                {turn.steps && <StepPills steps={turn.steps} working={isGenerating && turn.id === lastAssistant?.id && !turn.tone} ms={turn.tone ? turn.ms : elapsed} />}
                {turn.text && <p className="aid-answer">{turn.tone === 'error' && <AlertTriangle size={14} aria-hidden="true" />}{turn.text}</p>}
                {turn.tone === 'question' && turn.id === lastAssistant?.id && turn.options && <div className="aid-options" role="group" aria-label="Quick answers">
                  {turn.options.map(option => <button key={option} type="button" className="ah-chip" disabled={isGenerating} onClick={() => void send(option)}>{option}</button>)}
                </div>}
                {turn.id === lastAssistant?.id && turn.editPrompt && <button type="button" className="arena-outline arena-sm" onClick={() => {
                  setPromptText(turn.editPrompt!);
                  input.current?.focus();
                }}>Edit prompt</button>}
                {turn.tone === 'error' && <button type="button" className="arena-outline arena-sm" onClick={() => void send()} disabled={!promptText.trim() || isGenerating}><RotateCcw size={14} /> Try again</button>}
                {pending?.turnId === turn.id && <section className="studio-confirm aid-confirm" aria-label="Check the bracket settings">
                  <RequestSummary request={pending.request} source={pending.source} />
                  <div className="studio-confirm-actions">
                    <button type="button" className="arena-outline" onClick={editPrompt}>Edit prompt</button>
                    <button type="button" className="arena-primary" onClick={() => build()}><Check size={16} /> Build bracket</button>
                  </div>
                </section>}
                {turn.built && <div className="aid-built">
                  <dl>
                    <div><dt>Teams</dt><dd>{turn.built.teams}</dd></div>
                    <div><dt>Matches</dt><dd>{turn.built.matches}</dd></div>
                    <div><dt>Rounds</dt><dd>{turn.built.rounds}</dd></div>
                    <div><dt>BYEs</dt><dd>{turn.built.byes}</dd></div>
                  </dl>
                  {turn.id === lastAssistant?.id && <div className="aid-built-actions">
                    {lastBuild.current?.request.seeding === 'Random draw' && lastBuild.current.request.teams.length > 0 && <button type="button" className="arena-outline arena-sm" onClick={() => build(lastBuild.current)}><RotateCcw size={15} /> Draw again</button>}
                    <button type="button" className="arena-primary arena-sm" onClick={() => document.querySelector('.sb-board')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}><ArrowDown size={15} /> View the bracket</button>
                  </div>}
                </div>}
              </article>)}
          </div>
        </section>}

        <div className="aid-composer-wrap">
          <label htmlFor="bracket-prompt" className="studio-label">{questionFor ? 'Your answer' : 'Tournament prompt'}<Req /></label>
          <div className="studio-composer">
            <textarea
              id="bracket-prompt"
              ref={input}
              aria-required="true"
              rows={3}
              value={promptText}
              onChange={event => setPromptText(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !isGenerating) { event.preventDefault(); void send(); }
              }}
              placeholder={questionFor ? 'Answer, or pick one above.' : '16-team Dota 2, single elimination, Bo3'}
              className="studio-prompt-input"
            />
            <div className="aid-composer-foot">
              <span className="studio-muted">{questionFor
                ? <button type="button" className="chat-text-link" onClick={() => setQuestionFor(null)}>Start over</button>
                : `2 to ${MAX_BRACKET_TEAMS} teams · Enter to send`}</span>
              <button type="button" onClick={() => void send()} disabled={isGenerating || !promptText.trim()} className="arena-primary"
                aria-label={isGenerating ? 'Reading prompt' : questionFor ? 'Send answer' : 'Generate bracket'}>
                {isGenerating ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <ArrowUp className="w-4 h-4 stroke-[2.5]" />}
                <span>{isGenerating ? `Reading… ${seconds(elapsed)}` : questionFor ? 'Send answer' : 'Generate bracket'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <AiStage phase={phase} request={stageRequest} built={phase === 'built' ? lastAssistant?.built : undefined} draft={phase === 'built' ? lastDraft : undefined} />
    </div>
  );
};
