import React, { useRef, useState } from 'react';
import { GameTitle } from '../../lib/types';
import { firestoreService } from '../../lib/firestore';
import { useToast } from '../ui/Toast';
import { Modal } from '../ui/Modal';
import { ConfirmModal } from '../ui/ConfirmModal';
import { RANK_GAMES } from '../../lib/gameRanks';
import { Req } from '../ui/Req';
import { errorMessage } from '../../lib/errors';
import { Check, Edit2, Eye, EyeOff, Gamepad2, Link as LinkIcon, Plus, Trash2, Trophy, Upload } from '../ui/Icons';
import './adminPoster.css';
import './schedulePoster.css';
import './gamesPoster.css';

/** One pick per picture (CODM MP and BR share art). */
const PRESET_BANNERS = RANK_GAMES.map(game => ({ name: game.name, url: game.image })).filter((p, i, all) => all.findIndex(q => q.url === p.url) === i);
/** Covers may be a site picture (/fairplay-mlbb.webp), an https link, or an uploaded picture shrunk to a small data URL. */
const isValidBanner = (url: string) => /^https:\/\/[^\s]+$/i.test(url) || /^\/(?!\/)[\w./-]+\.(png|jpe?g|webp|gif|svg|avif)$/i.test(url) || /^data:image\/(png|jpeg|webp|gif);base64,/.test(url);

/** The catalog is one shared record, so an uploaded cover is shrunk to at most 960x540 (about 100 KB) before saving. */
function shrinkImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 960 / img.naturalWidth, 540 / img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(objectUrl);
      let data = canvas.toDataURL('image/webp', 0.8);
      if (!data.startsWith('data:image/webp')) data = canvas.toDataURL('image/jpeg', 0.8);
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('That picture could not be opened. Try a PNG or JPEG.')); };
    img.src = objectUrl;
  });
}

type Visibility = GameTitle['visibility'];
/** One colour and one short line per visibility, used on the cards and in the pop-up. */
const VISIBILITY: Record<Visibility, { tone: string; short: string; hint: string; icon: typeof Eye }> = {
  'Show everywhere': { tone: 'is-success', short: 'Everywhere', hint: 'Brackets, schedules and team sign-up', icon: Eye },
  'Tournaments only': { tone: 'is-info', short: 'Tournaments only', hint: 'Brackets and schedules, no team sign-up', icon: Trophy },
  Hidden: { tone: 'is-muted', short: 'Hidden', hint: 'Off-season. Nobody sees it yet', icon: EyeOff },
};
const visibilityOf = (game: GameTitle) => VISIBILITY[game.visibility] || VISIBILITY['Show everywhere'];

interface GamesCategoriesViewProps {
  games: GameTitle[];
  categories?: string[];
}

export const GamesCategoriesView: React.FC<GamesCategoriesViewProps> = ({ games }) => {
  const { showToast } = useToast();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [gameName, setGameName] = useState('');
  const [formError, setFormError] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('Show everywhere');
  const [saving, setSaving] = useState(false);
  const [gameToDelete, setGameToDelete] = useState<GameTitle | null>(null);
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const teams = games.reduce((sum, game) => sum + (game.registeredTeams || 0), 0);
  const everywhere = games.filter(game => game.visibility === 'Show everywhere' || !game.visibility).length;
  const limited = games.length - everywhere;

  const openAddModal = () => {
    setFormError(''); setEditingGameId(null); setGameName(''); setBannerUrl(''); setVisibility('Show everywhere'); setIsModalOpen(true);
  };
  const openEditModal = (game: GameTitle) => {
    setFormError(''); setEditingGameId(game.id); setGameName(game.name); setBannerUrl(game.bannerImage);
    setVisibility(VISIBILITY[game.visibility] ? game.visibility : 'Show everywhere'); setIsModalOpen(true);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { setFormError('Choose a PNG, JPEG, WebP, or GIF image.'); return; }
    if (file.size > 10 * 1024 * 1024) { setFormError('Choose an image smaller than 10 MB.'); return; }
    shrinkImage(file).then(data => { setBannerUrl(data); setFormError(''); }).catch(error => setFormError(errorMessage(error, 'That picture could not be opened.')));
  };

  const handleSaveGame = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const name = gameName.trim();
    if (name.length < 2 || name.length > 80) { setFormError('Use a game name between 2 and 80 characters.'); return; }
    if (games.some(g => g.id !== editingGameId && g.name.toLowerCase() === name.toLowerCase())) { setFormError('A game with this name already exists.'); return; }
    const finalBanner = bannerUrl.trim();
    if (finalBanner && !isValidBanner(finalBanner)) {
      setFormError('Choose a cover, upload an image, or enter an HTTPS image link.'); return;
    }
    setSaving(true);
    try {
      if (editingGameId) {
        const existing = games.find(g => g.id === editingGameId);
        if (existing) {
          await firestoreService.updateGame({ ...existing, name, bannerImage: finalBanner, visibility });
          showToast(`Saved ${name}.`, 'success');
        }
      } else {
        await firestoreService.addGame({ id: `game-${Date.now()}`, name, registeredTeams: 0, visibility, bannerImage: finalBanner, category: 'Esports' });
        showToast(`Added ${name}.`, 'success');
      }
      setIsModalOpen(false);
    } catch (error) { setFormError(errorMessage(error, 'The game could not be saved.')); }
    finally { setSaving(false); }
  };

  const confirmDeleteGame = async () => {
    if (!gameToDelete) return;
    const game = gameToDelete;
    setGameToDelete(null);
    try {
      await firestoreService.removeGame(game.id);
      showToast(`Removed ${game.name}.`, 'info');
    } catch (error) { showToast(errorMessage(error, `${game.name} could not be removed.`), 'error'); }
  };

  const preview = VISIBILITY[visibility];
  const PreviewIcon = preview.icon;

  return <div className="module-page adp sch gm">
    <header className="adp-head">
      <span className="adp-giant" aria-hidden="true">Games</span>
      <div className="adp-title">
        <h1><span className="adp-count">{games.length}</span> <span className="is-thin">{games.length === 1 ? 'game' : 'games'}</span></h1>
        <p>The titles teams sign up for and brackets are built on.</p>
      </div>
      <div className="adp-head-actions">
        <button type="button" className="arena-primary" onClick={openAddModal}><Plus size={16} aria-hidden="true" />Add game</button>
      </div>
    </header>

    <ul className="sch-stats" aria-label="Game catalog summary">
      <li className="is-brand"><b>{teams}</b><span>Teams registered</span><small>across every game</small></li>
      <li className="is-success"><b>{everywhere}</b><span>Shown everywhere</span><small>brackets, schedules, sign-up</small></li>
      <li className={limited ? 'is-info' : 'is-muted'}><b>{limited}</b><span>Limited or hidden</span><small>tournaments only or off-season</small></li>
    </ul>

    <ul className="gm-grid" aria-label="Games">
      {games.map((game, index) => {
        const v = visibilityOf(game);
        const VIcon = v.icon;
        const noArt = broken.has(game.id) || !game.bannerImage;
        return <li key={game.id} className={`gm-card ${v.tone}${game.visibility === 'Hidden' ? ' is-hidden' : ''}`} style={{ '--i': index } as React.CSSProperties}>
          <button type="button" className="gm-cover" onClick={() => openEditModal(game)} aria-label={`Edit ${game.name}`}>
            {/* Art on top, name on a solid band below: cover pictures carry their own logos, so text never sits on them. */}
            <span className="gm-art">
              {noArt ? <span className="gm-art-blank" aria-hidden="true"><Gamepad2 size={40} /></span>
                : <img src={game.bannerImage} alt="" referrerPolicy="no-referrer" onError={() => setBroken(prev => new Set(prev).add(game.id))} />}
              <span className="adp-pill gm-vis"><VIcon size={13} aria-hidden="true" />{v.short}</span>
            </span>
            <span className="gm-body">
              <strong className="gm-name">{game.name}</strong>
              <span className="gm-teams"><b>{game.registeredTeams || 0}</b><small>{game.registeredTeams === 1 ? 'team' : 'teams'} registered</small></span>
            </span>
          </button>
          <div className="gm-tools">
            <button type="button" className="gm-tool" onClick={() => openEditModal(game)} aria-label={`Edit ${game.name}`} data-tip="Edit"><Edit2 size={16} aria-hidden="true" /></button>
            <button type="button" className="gm-tool is-danger" onClick={() => setGameToDelete(game)} aria-label={`Remove ${game.name}`} data-tip="Remove"><Trash2 size={16} aria-hidden="true" /></button>
          </div>
        </li>;
      })}
      <li className="gm-card is-add">
        <button type="button" className="gm-add" onClick={openAddModal}>
          <span className="gm-add-icon" aria-hidden="true"><Plus size={26} /></span>
          <strong>Add game</strong>
          <small>Name, cover and where it shows</small>
        </button>
      </li>
    </ul>

    <Modal icon={<Gamepad2 size={22} />} open={isModalOpen} title={editingGameId ? 'Edit game' : 'Add a game'} description="Every staff account sees the same list."
      busy={saving} onClose={() => setIsModalOpen(false)} className="gm-dialog">
      <form onSubmit={handleSaveGame} className="gm-form" noValidate>
        {/* Live preview: the card exactly as it will look on the page. */}
        <div className={`gm-preview ${preview.tone}`} aria-hidden="true">
          <span className="gm-art">
            {bannerUrl ? <img key={bannerUrl} src={bannerUrl} alt="" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.display = 'none'; }} />
              : <span className="gm-art-blank"><Gamepad2 size={36} /><small>No cover yet</small></span>}
            <span className="adp-pill gm-vis"><PreviewIcon size={13} />{preview.short}</span>
          </span>
          <span className="gm-body">
            <strong className="gm-name">{gameName.trim() || 'Game name'}</strong>
          </span>
        </div>

        <label className="gm-field" htmlFor="game-name"><span>Game name<Req /></span>
          <input id="game-name" type="text" minLength={2} maxLength={80} required value={gameName} onChange={e => setGameName(e.target.value)} placeholder="e.g. Valorant, Tekken 8" />
        </label>

        <fieldset className="gm-field">
          <legend>Cover</legend>
          <div className="gm-covers">
            {PRESET_BANNERS.map(preset => <button key={preset.name} type="button" className="gm-cover-pick" aria-pressed={bannerUrl === preset.url} title={preset.name}
              onClick={() => setBannerUrl(preset.url)}>
              <img src={preset.url} alt={preset.name} />
              {bannerUrl === preset.url && <i aria-hidden="true"><Check size={14} strokeWidth={3} /></i>}
            </button>)}
            <button type="button" className="gm-cover-pick is-upload" onClick={() => fileInputRef.current?.click()}>
              <Upload size={18} aria-hidden="true" /><span>Upload</span>
            </button>
            <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleFileUpload} className="sr-only" tabIndex={-1} aria-hidden="true" />
          </div>
          <span className="gm-url">
            <LinkIcon size={16} aria-hidden="true" />
            <input type="text" aria-label="Cover image link" value={/^https?:/i.test(bannerUrl) ? bannerUrl : ''} onChange={e => setBannerUrl(e.target.value)}
              placeholder={bannerUrl.startsWith('data:') ? 'Uploaded picture in use' : 'Or paste an image link (https://)'} />
          </span>
        </fieldset>

        <fieldset className="gm-field">
          <legend>Where it shows</legend>
          <div className="gm-vis-options" role="radiogroup" aria-label="Where it shows">
            {(Object.keys(VISIBILITY) as Visibility[]).map(key => {
              const item = VISIBILITY[key];
              const Icon = item.icon;
              return <label key={key} className={`gm-vis-option ${item.tone}${visibility === key ? ' is-on' : ''}`}>
                <input type="radio" name="gm-visibility" className="sr-only" checked={visibility === key} onChange={() => setVisibility(key)} />
                <Icon size={18} aria-hidden="true" />
                <strong>{item.short}</strong>
                <small>{item.hint}</small>
              </label>;
            })}
          </div>
        </fieldset>

        {formError && <p role="alert" className="module-error">{formError}</p>}
        <div className="dialog-actions">
          <button type="button" className="arena-outline" disabled={saving} onClick={() => setIsModalOpen(false)}>Cancel</button>
          <button type="submit" className="arena-primary" disabled={saving}>{saving ? 'Saving…' : editingGameId ? 'Save game' : 'Add game'}</button>
        </div>
      </form>
    </Modal>

    <ConfirmModal isOpen={Boolean(gameToDelete)} title="Remove this game?" description={`${gameToDelete?.name || 'This game'} leaves the catalog for every staff account.`}
      confirmLabel="Remove game" isDestructive onConfirm={confirmDeleteGame} onCancel={() => setGameToDelete(null)} />
  </div>;
};
