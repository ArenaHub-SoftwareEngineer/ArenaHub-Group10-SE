// The champion moment: a full-screen 3D celebration (three/ChampionStage) over the game's official art, with the
// team's name in poster type and, when the organizer added one, the team picture. Opened from Bracket Studio and
// the public Brackets page once a bracket or Battle Royale event has a champion.
import React, { Suspense, lazy, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { Champion } from '../../lib/champion';
import { teamInitials } from '../../lib/bracketAppearance';
import { prepareTeamPhoto, TEAM_IMAGE_TYPES } from '../../lib/teamImage';
import { errorMessage } from '../../lib/errors';
import { StageBoundary, reducedMotion, saveData, webglAvailable } from '../three/ArenaHero';
import { Camera, LoaderCircle, RotateCcw, Trash2, Trophy, X } from '../ui/Icons';
import { useToast } from '../ui/Toast';
import './champion.css';

const ChampionStage = lazy(() => import('../three/ChampionStage'));

export interface ChampionCelebrationProps {
  champion: Champion;
  onClose: () => void;
  /** Organizers only: save or remove the optional team picture. */
  onPhoto?: (photo: string | undefined) => Promise<void>;
  /** The picture is a placeholder (Hall of champions slot with no real team picture yet). */
  sample?: boolean;
}

export function ChampionCelebration({ champion, onClose, onPhoto, sample = false }: ChampionCelebrationProps) {
  const [playKey, setPlayKey] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [still] = useState(reducedMotion);
  const [webgl] = useState(() => webglAvailable() && !saveData());
  const [lite] = useState(() => window.matchMedia('(max-width: 767px)').matches || (navigator.hardwareConcurrency || 8) <= 4);
  const closeButton = useRef<HTMLButtonElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const monogram = champion.collegeCode || teamInitials(champion.name);
  // With WebGL the team picture hangs inside the 3D scene; the flat card is the fallback.
  const photoIn3d = webgl && !!champion.photo;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; before?.focus?.(); };
  }, [onClose]);

  const { showToast } = useToast();
  const pickPhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen || !onPhoto) return;
    setBusy(true); setError('');
    try { await onPhoto(await prepareTeamPhoto(chosen)); setPlayKey(key => key + 1); showToast('Champion photo saved.'); }
    catch (problem) { setError(errorMessage(problem, 'The picture was not saved.')); }
    finally { setBusy(false); }
  };
  const removePhoto = async () => {
    if (!onPhoto) return;
    setBusy(true); setError('');
    try { await onPhoto(undefined); showToast('Champion photo removed.'); }
    catch (problem) { setError(errorMessage(problem, 'The picture was not removed.')); }
    finally { setBusy(false); }
  };

  const style = {
    '--champ': champion.color, '--champ-a': champion.theme.primary, '--champ-b': champion.theme.secondary,
  } as CSSProperties;

  return createPortal(<div className={`champ${ready ? ' is-ready' : ''}${still ? ' is-still' : ''}${champion.photo ? (photoIn3d ? ' has-stage-photo' : ' has-photo') : ''}`} style={style}
    role="dialog" aria-modal="true" aria-labelledby="champ-name" aria-describedby="champ-detail" data-game={champion.game}>
    {/* The game's official art, slowly pushing in under a wash of its colours. */}
    <div className="champ-art" aria-hidden="true" key={`art-${playKey}`}>
      {champion.theme.art && <img src={champion.theme.art} alt="" />}
      <span className="champ-wash" />
      <span className="champ-vignette" />
    </div>

    <div className="champ-stage" aria-hidden="true">
      {webgl ? <StageBoundary fallback={<FlatCrest champion={champion} monogram={monogram} />} onError={() => setReady(true)}>
        <Suspense fallback={null}>
          <ChampionStage logo={champion.logo} monogram={monogram} color={champion.color} primary={champion.theme.primary} secondary={champion.theme.secondary}
            playKey={playKey} still={still} lite={lite} roomy={!!champion.photo && !photoIn3d} photo={photoIn3d ? champion.photo : undefined} onReady={() => setReady(true)} />
        </Suspense>
      </StageBoundary> : <FlatCrest champion={champion} monogram={monogram} />}
    </div>

    <span className="champ-giant" aria-hidden="true" key={`giant-${playKey}`}>Champions</span>

    <header className="champ-top">
      <span className="champ-game">{champion.theme.label}</span>
      <span className="champ-event">{champion.eventTitle}</span>
    </header>

    <div className="champ-copy" key={`copy-${playKey}`}>
      <span className="champ-kicker"><Trophy size={16} aria-hidden="true" /> Champion</span>
      <h2 id="champ-name">{champion.name}</h2>
      {champion.collegeName && <p className="champ-college">{champion.collegeName}</p>}
      <p id="champ-detail" className="champ-detail">{champion.detail}</p>
      {champion.runnerUp && <p className="champ-runner">Runner-up · {champion.runnerUp}</p>}
      {sample && champion.photo && <p className="champ-sample">Sample picture · the real team picture goes here</p>}
    </div>

    {champion.photo && !photoIn3d && <figure className="champ-photo" key={`photo-${playKey}`}>
      <img src={champion.photo} alt={`${champion.name} team picture`} />
    </figure>}

    <div className="champ-actions">
      {onPhoto && <>
        <input ref={file} type="file" accept={TEAM_IMAGE_TYPES} hidden onChange={event => void pickPhoto(event)} />
        <button type="button" className="champ-btn" disabled={busy} onClick={() => file.current?.click()}>
          {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Camera size={16} aria-hidden="true" />}
          {champion.photo ? 'Change team picture' : 'Add team picture'}
        </button>
        {champion.photo && <button type="button" className="champ-btn" disabled={busy} onClick={() => void removePhoto()}><Trash2 size={16} aria-hidden="true" /> Remove picture</button>}
      </>}
      <button type="button" className="champ-btn" onClick={() => setPlayKey(key => key + 1)}><RotateCcw size={16} aria-hidden="true" /> Replay</button>
      <button ref={closeButton} type="button" className="champ-btn is-close" onClick={onClose}><X size={16} aria-hidden="true" /> Close</button>
      {error && <p className="champ-error" role="alert">{error}</p>}
    </div>
  </div>, document.body);
}

function FlatCrest({ champion, monogram }: { champion: Champion; monogram: string }) {
  return <span className="champ-flat">{champion.logo ? <img src={champion.logo} alt="" /> : <b>{monogram}</b>}</span>;
}
