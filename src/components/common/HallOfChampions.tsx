// Hall of champions, on the Teams page (staff and viewers): pick a year, see who won MLBB, CODM Multiplayer,
// CODM Battle Royale and Dota 2 that year as big team-picture cards. Tapping a card plays the 3D champion moment
// with the team picture inside the scene. Staff add or correct a year's winners from the same cards.
// Finished ArenaHub brackets fill their slot by themselves (lib/hallOfFame buildHall); empty slots show a sample picture.
import React, { useCallback, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { BracketDraft } from '../../lib/types';
import { buildHall, hallChampion, hallId, hallProblem, hallYears, HALL_GAMES, HALL_GAME_LABEL, HALL_PHOTO_MAX, HALL_SAMPLE_PHOTO, HALL_TEXT_MAX, type HallEntry, type HallGame, type HallRecord } from '../../lib/hallOfFame';
import { CHAMPION_THEMES } from '../../lib/champion';
import { deleteHallRecord, saveHallRecord, useHallRecords } from '../../lib/data/hallOfFameStore';
import { INSTITUTION_COLLEGES } from '../../lib/colleges';
import { prepareHallPhoto, TEAM_IMAGE_TYPES } from '../../lib/teamImage';
import { errorMessage } from '../../lib/errors';
import { ChampionCelebration } from './ChampionCelebration';
import { Modal } from '../ui/Modal';
import { Req } from '../ui/Req';
import { useToast } from '../ui/Toast';
import { Camera, LoaderCircle, Pencil, Plus, Trash2, Trophy } from '../ui/Icons';
import './hallOfChampions.css';

interface Props {
  /** Every bracket the page knows (this season and archived); finished ones fill their year's slot. */
  events: BracketDraft[];
  /** College code -> logo, as the Teams page shows it. */
  logos: Record<string, string | undefined>;
  readOnly: boolean;
}

export function HallOfChampions({ events, logos, readOnly }: Props) {
  const { records, failed } = useHallRecords();
  const entries = useMemo(() => buildHall(records, events, logos), [records, events, logos]);
  const years = useMemo(() => hallYears(entries), [entries]);
  const [picked, setPicked] = useState<number | null>(null);
  // Start on the newest year that has a winner, else last year (where the past champions go).
  const year = picked ?? years.find(y => entries.some(entry => entry.year === y)) ?? years[1] ?? years[0];
  const [playing, setPlaying] = useState<{ game: HallGame; entry?: HallEntry } | null>(null);
  const [editing, setEditing] = useState<{ year: number; game: HallGame; entry?: HallEntry } | null>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const shown = HALL_GAMES.map(game => ({ game, entry: entries.find(entry => entry.year === year && entry.game === game) }));
  const filled = shown.filter(slot => slot.entry).length;

  const keyMove = (e: React.KeyboardEvent, index: number) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = years[(index + step + years.length) % years.length];
    setPicked(next);
    tabs.current?.querySelector<HTMLButtonElement>(`[data-year="${next}"]`)?.focus();
  };

  const champion = playing && hallChampion(playing.entry, year, playing.game);
  const closeMoment = useCallback(() => setPlaying(null), []);

  return <section className="hall" aria-labelledby="hall-title">
    <header className="hall-head">
      <div className="hall-title">
        <h3 id="hall-title"><Trophy size={18} aria-hidden="true" /> Hall of champions</h3>
        <p>{filled ? `${year} · ${filled} of ${HALL_GAMES.length} games decided` : `${year} · no champions added yet`}</p>
      </div>
      <div ref={tabs} className="ah-tabs hall-years" role="tablist" aria-label="Year">
        {years.map((y, index) => <button key={y} type="button" role="tab" data-year={y} aria-selected={y === year} tabIndex={y === year ? 0 : -1}
          aria-controls="hall-grid" onClick={() => setPicked(y)} onKeyDown={e => keyMove(e, index)}>{y}</button>)}
      </div>
      {!readOnly && <button type="button" className="arena-outline arena-sm hall-add-year"
        onClick={() => setEditing({ year: Math.min(...years) - 1, game: 'mlbb' })}><Plus size={14} aria-hidden="true" /> Earlier year</button>}
    </header>
    {failed && <p className="field-hint">The hall could not be loaded. Champions from brackets are still shown.</p>}

    <ul id="hall-grid" className="hall-grid" role="tabpanel" aria-label={`${year} champions`} key={year}>
      {shown.map(({ game, entry }, index) => {
        const photo = entry?.photo || HALL_SAMPLE_PHOTO[game];
        const art = CHAMPION_THEMES[game].art;
        return <li key={game} className={`hall-card${entry ? '' : ' is-empty'}`} style={{ '--i': index, '--crest': entry?.color || '#ff6600' } as CSSProperties}>
          <button type="button" className="hall-card-open" onClick={() => setPlaying({ game, entry })}
            aria-label={entry ? `${year} ${HALL_GAME_LABEL[game]} champion: ${entry.teamName}. Play the champion moment` : `${year} ${HALL_GAME_LABEL[game]}: no champion yet. Preview the champion moment`}>
            <img className="hall-card-photo" src={photo} alt="" loading="lazy" draggable={false} />
            <span className="hall-card-shade" aria-hidden="true" />
            <span className="hall-card-game" aria-hidden="true">{art && <img src={art} alt="" />}{HALL_GAME_LABEL[game]}</span>
            {!entry?.photo && <span className="hall-card-sample" aria-hidden="true">Sample picture</span>}
            <span className="hall-card-text" aria-hidden="true">
              {entry ? <>
                <span className="hall-card-team">
                  <span className={`hall-card-badge${entry.logo ? '' : ' is-empty'}`}>{entry.logo ? <img src={entry.logo} alt="" /> : <b>{entry.collegeCode || entry.teamName.slice(0, 3).toUpperCase()}</b>}</span>
                  <strong>{entry.teamName}</strong>
                </span>
                <small>{[entry.collegeName, entry.detail].filter(Boolean).join(' · ')}</small>
              </> : <>
                <strong className="hall-card-tba">{year >= new Date().getFullYear() ? 'To be decided' : 'Not added yet'}</strong>
                <small>{readOnly ? 'The organizers will add this winner.' : 'Add the winner and a team picture.'}</small>
              </>}
            </span>
            <span className="hall-card-play" aria-hidden="true"><Trophy size={14} /> {entry ? 'Champion moment' : 'Preview'}</span>
          </button>
          {!readOnly && <button type="button" className="hall-card-edit" onClick={() => setEditing({ year, game, entry })}
            aria-label={entry ? `Edit the ${year} ${HALL_GAME_LABEL[game]} champion` : `Add the ${year} ${HALL_GAME_LABEL[game]} champion`}>
            {entry ? <Pencil size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}{entry ? 'Edit' : 'Add'}
          </button>}
        </li>;
      })}
    </ul>

    {champion && <ChampionCelebration champion={champion} sample={champion.sample} onClose={closeMoment} />}
    {editing && <HallEditor key={`${editing.year}:${editing.game}`} start={editing} entries={entries}
      onClose={() => setEditing(null)} onSaved={saved => { setPicked(saved); setEditing(null); }} />}
  </section>;
}

function HallEditor({ start, entries, onClose, onSaved }: {
  start: { year: number; game: HallGame; entry?: HallEntry }; entries: HallEntry[]; onClose: () => void; onSaved: (year: number) => void;
}) {
  const { showToast } = useToast();
  const [form, setForm] = useState<HallRecord>(() => ({
    year: start.year, game: start.game, teamName: start.entry?.teamName || '', collegeCode: start.entry?.collegeCode || '',
    runnerUp: start.entry?.runnerUp || '', detail: start.entry?.source === 'record' ? start.entry.detail || '' : '', photo: start.entry?.photo,
  }));
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<HallRecord>) => { setError(''); setForm(current => ({ ...current, ...patch })); };
  const current = entries.find(entry => entry.id === hallId(Number(form.year), form.game));
  const stored = current?.source === 'record';

  async function pickPhoto(file?: File) {
    if (!file) return;
    setPhotoBusy(true); setError('');
    try { set({ photo: await prepareHallPhoto(file, HALL_PHOTO_MAX) }); }
    catch (problem) { setError(errorMessage(problem, 'The picture could not be added.')); }
    finally { setPhotoBusy(false); }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const record = { ...form, year: Number(form.year) };
    const problem = hallProblem(record);
    if (problem) { setError(problem); return; }
    setBusy(true);
    try { await saveHallRecord(record); showToast(`${record.year} ${HALL_GAME_LABEL[record.game]} champion saved.`); onSaved(record.year); }
    catch (problem) { setError(errorMessage(problem, 'The champion could not be saved.')); setBusy(false); }
  }

  async function remove() {
    if (!window.confirm(`Remove the ${form.year} ${HALL_GAME_LABEL[form.game]} champion from the hall?`)) return;
    setBusy(true);
    try { await deleteHallRecord(Number(form.year), form.game); showToast('Removed from the hall.'); onClose(); }
    catch (problem) { setError(errorMessage(problem, 'The champion could not be removed.')); setBusy(false); }
  }

  return <Modal open title={start.entry ? 'Edit champion' : 'Add a champion'} description="Shown to everyone on the Teams page."
    icon={<Trophy size={20} />} onClose={onClose} busy={busy} className="hall-dialog">
    <form className="hall-form" onSubmit={save} noValidate>
      <div className="hall-form-row">
        <label className="hall-form-year"><Req>Year</Req>
          <input type="number" inputMode="numeric" required min={2000} max={new Date().getFullYear() + 1} value={form.year}
            onChange={e => set({ year: Number(e.target.value) })} /></label>
        <fieldset className="hall-form-games">
          <legend><Req>Game</Req></legend>
          <div className="hall-game-picks">
            {HALL_GAMES.map(game => <label key={game} className={`hall-game-pick${form.game === game ? ' is-on' : ''}`}>
              <input type="radio" name="hall-game" value={game} checked={form.game === game} onChange={() => set({ game })} />
              {CHAMPION_THEMES[game].art && <img src={CHAMPION_THEMES[game].art} alt="" />}
              <span>{HALL_GAME_LABEL[game]}</span>
            </label>)}
          </div>
        </fieldset>
      </div>
      {current?.source === 'bracket' && <p className="field-hint">Filled from the finished {form.year} bracket. Saving here shows your version instead.</p>}
      <div className="hall-form-row">
        <label><Req>Winning team</Req>
          <input required minLength={2} maxLength={HALL_TEXT_MAX.teamName} value={form.teamName} autoComplete="off" placeholder="CCS Phoenix" onChange={e => set({ teamName: e.target.value })} /></label>
        <label><span>College <small>optional</small></span>
          <select value={form.collegeCode || ''} onChange={e => set({ collegeCode: e.target.value })}>
            <option value="">Not a college team</option>
            {INSTITUTION_COLLEGES.map(college => <option key={college.code} value={college.code}>{college.code} · {college.name}</option>)}
          </select></label>
      </div>
      <div className="hall-form-row">
        <label><span>Runner-up <small>optional</small></span>
          <input maxLength={HALL_TEXT_MAX.runnerUp} value={form.runnerUp || ''} autoComplete="off" onChange={e => set({ runnerUp: e.target.value })} /></label>
        <label><span>Short note <small>optional</small></span>
          <input maxLength={HALL_TEXT_MAX.detail} value={form.detail || ''} autoComplete="off" placeholder="Beat CAIS 3–1 in the final" onChange={e => set({ detail: e.target.value })} /></label>
      </div>
      <div className="hall-form-photo">
        <span className="hall-form-label">Team picture <small>optional · the team together, with the trophy if you have one</small></span>
        <div className="hall-form-photo-row">
          <span className={`hall-form-preview${form.photo ? '' : ' is-sample'}`}>
            {photoBusy ? <LoaderCircle size={20} className="animate-spin" aria-hidden="true" /> : <img src={form.photo || HALL_SAMPLE_PHOTO[form.game]} alt="" />}
            {!form.photo && !photoBusy && <em>Sample</em>}
          </span>
          <div className="hall-form-photo-actions">
            <label className="arena-outline arena-sm hall-upload"><Camera size={14} aria-hidden="true" /> {form.photo ? 'Change picture' : 'Add picture'}
              <input type="file" accept={TEAM_IMAGE_TYPES} disabled={photoBusy || busy}
                onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void pickPhoto(file); }} /></label>
            {form.photo && <button type="button" className="arena-outline arena-sm" onClick={() => set({ photo: undefined })}><Trash2 size={14} aria-hidden="true" /> Remove picture</button>}
            <small>Landscape works best. It is cropped to 16:9.</small>
          </div>
        </div>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        {stored && <button type="button" className="arena-outline arena-danger-text hall-remove" disabled={busy} onClick={() => void remove()}><Trash2 size={16} aria-hidden="true" /> Remove</button>}
        <button type="button" className="arena-outline" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="arena-primary" disabled={busy || photoBusy || form.teamName.trim().length < 2}>
          {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Trophy size={16} aria-hidden="true" />} Save champion</button>
      </div>
    </form>
  </Modal>;
}
