import React, { useEffect, useRef, useState } from 'react';
import type { Match, User } from '../../../lib/types';
import { BROADCAST_DELAYS, DEFAULT_BROADCAST_DELAY, broadcastDelayLabel, broadcastPlatformLabel, broadcastThumbnails, canBroadcastMatch, safeBroadcastDelay, channelEmbedUrl, parseBroadcastLink, isWatchableLiveMatch, preferredMatchBroadcast, safeThumbnailUrl } from '../../../lib/streamUtils';
import { uploadBroadcastThumbnail } from '../../../lib/thumbnailUpload';
import { bracketScheduleLabel } from '../../../lib/calendar';
import { errorMessage } from '../../../lib/errors';
import { matchName } from '../../../lib/matchName';
import { workspaceHref } from '../../../lib/navigation';
import { BroadcastPlayer } from '../../common/BroadcastPlayer';
import { matchTitle } from '../../common/MatchPicker';
import { ConfirmModal } from '../../ui/ConfirmModal';
import { Req } from '../../ui/Req';
import { ArrowRight, Check, CheckCircle2, Eye, Link2, LoaderCircle, Radio, Upload } from '../../ui/Icons';
import { useToast } from '../../ui/Toast';
import { Modal } from '../../ui/Modal';
import { LiveChatPanel } from '../../spectator/LiveChatPanel';
import { useBroadcastDraft } from './broadcastDraft';
import './broadcastWizard.css';

export function BroadcastWizard({ userId, currentUser, selected, artwork, bracketTitle, open, onClose, onConnect, children }: {
  userId: string;
  currentUser?: User;
  selected: Match;
  artwork?: string;
  bracketTitle: string;
  open: boolean;
  onClose: () => void;
  onConnect: (input: { url: string; title: string; thumbnailUrl?: string; delaySeconds: number }) => Promise<void>;
  children?: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState(false);
  const noticeRef = useRef<HTMLDivElement>(null);
  const { showToast } = useToast();
  const [discardOpen, setDiscardOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const { draft, hasDraft, edit, discard } = useBroadcastDraft(userId, selected.id);
  const url = draft.url ?? preferredMatchBroadcast(selected)?.url ?? '';
  const title = draft.title ?? selected.streamTitle ?? matchTitle(selected);
  const source = parseBroadcastLink(url);
  const plays = Boolean(source && (source.embedUrl || channelEmbedUrl(source.url, window.location.hostname)));
  const sourceUrl = source?.url;
  const invalidLink = Boolean(url.trim() && !source);
  const savedThumbnail = selected.thumbnail?.source === 'custom' ? selected.thumbnail.url : undefined;
  const uploaded = safeThumbnailUrl(draft.customThumb ?? savedThumbnail) ?? '';
  // The live's own thumbnail is the default; an uploaded picture is optional.
  const thumbChoice = draft.thumbChoice ?? (selected.thumbnail?.source === 'custom' && uploaded ? 'custom' : 'stream');
  const liveThumb = source ? broadcastThumbnails({ status: 'live', streamUrl: source.embedUrl ?? undefined })[0] : undefined;
  const thumbnail = thumbChoice === 'custom' ? uploaded : '';
  const delay = safeBroadcastDelay(draft.delay ?? selected.broadcastDelaySeconds ?? DEFAULT_BROADCAST_DELAY);
  const onAir = isWatchableLiveMatch(selected);
  const disabled = busy || uploading || !canBroadcastMatch(selected);
  const previewing = open && source && previewUrl === source.url;

  useEffect(() => {
    if (!open || !sourceUrl) {
      setPreviewUrl('');
      return;
    }
    // Equivalent watch links share one iframe. Wait briefly before loading a different stream as the URL is typed.
    const timer = window.setTimeout(() => setPreviewUrl(sourceUrl), 350);
    return () => window.clearTimeout(timer);
  }, [open, sourceUrl]);

  useEffect(() => {
    if (!saved) return;
    // Bring the confirmation into view, then let the button go back to normal.
    noticeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const timer = window.setTimeout(() => setSaved(false), 2600);
    return () => window.clearTimeout(timer);
  }, [saved]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!source || (thumbChoice === 'custom' && !uploaded) || disabled) return;
    setBusy(true);
    setError('');
    setNotice('');
    setSaved(false);
    const wasOnAir = onAir;
    try {
      await onConnect({ url: source.url, title: title.trim() || matchTitle(selected), thumbnailUrl: thumbnail || undefined, delaySeconds: delay });
      discard(true);
      const name = title.trim() || matchTitle(selected);
      setNotice(wasOnAir ? 'Saved. Viewers see the new link, title and thumbnail now.' : `${name} is now on the Live page for every viewer.`);
      setSaved(true);
      showToast(wasOnAir ? `Broadcast saved. ${name} is still live.` : `You're live. ${name} is on air in ArenaHub.`);
    } catch (problem) {
      setError(errorMessage(problem, 'The broadcast could not be published.'));
    } finally {
      setBusy(false);
    }
  }

  async function chooseFile(file?: File) {
    if (!file || disabled) return;
    setUploading(true);
    setError('');
    setNotice('');
    try { edit({ customThumb: await uploadBroadcastThumbnail(selected.id, file), thumbChoice: 'custom' }); }
    catch (problem) { setError(errorMessage(problem, 'The thumbnail could not be uploaded.')); }
    finally { setUploading(false); }
  }

  return <>
    <Modal icon={<Radio size={22} />} open={open} title="Set up a broadcast" description={bracketTitle} className="broadcast-setup-dialog"
      busy={busy || uploading} onClose={() => { setPreviewUrl(''); setError(''); setNotice(''); onClose(); }}>
      <form className="bw bw-modal" onSubmit={event => void submit(event)} noValidate>
        <div className="bw-summary">
          <span className={`bw-summary-dot${onAir ? ' is-live' : ''}`} aria-hidden="true" />
          <span className="bw-summary-text"><strong>{matchTitle(selected)}</strong><small>{[matchName(selected), selected.roundName, bracketScheduleLabel(selected)].filter(Boolean).join(' · ')}</small></span>
          <span className={`desk-pill ${onAir ? 'is-live' : 'is-off'}`}>{onAir ? 'On air' : selected.status === 'completed' ? 'Ended' : selected.status === 'live' ? 'Link needed' : selected.status === 'pre-match' ? 'Paused' : 'Off air'}</span>
        </div>

        <div className="bw-setup-grid">
          <div className="bw-main">
            <div className="bw-link-fields">
              <label className="bw-field"><Req>Live link</Req>
                <span className={`bw-url is-${source ? 'ok' : invalidLink ? 'bad' : 'empty'}`}>
                  <Link2 size={18} aria-hidden="true" />
                  <input id="broadcast-live-link" type="url" value={url} maxLength={2000} autoComplete="off" disabled={disabled} required
                    onChange={event => { edit({ url: event.target.value }); setError(''); setNotice(''); }}
                    placeholder="https://…" aria-invalid={invalidLink} aria-describedby="bw-url-state" />
                </span>
              </label>
              <p id="bw-url-state" className={invalidLink ? 'field-error' : 'field-hint'} role={invalidLink ? 'status' : undefined}>
                {invalidLink ? 'Paste the public link of the live itself, starting with https://.'
                  : source ? `${broadcastPlatformLabel(source)} · ${plays ? 'Plays in ArenaHub' : 'Viewers tap Watch stream to open it'}`
                  : 'Facebook, YouTube, TikTok, Twitch, Kick or any public live link.'}
              </p>
            </div>

            <label className="bw-field"><Req>Broadcast title</Req><input type="text" value={title} maxLength={160} disabled={disabled} onChange={event => { edit({ title: event.target.value }); setNotice(''); }} /></label>

            <fieldset className="bw-field bw-delay" disabled={disabled}>
              <legend>Broadcast delay</legend>
              <div className="bw-delay-chips" role="radiogroup" aria-label="Broadcast delay" aria-describedby="bw-delay-hint">
                {BROADCAST_DELAYS.map(seconds => <button key={seconds} type="button" role="radio" aria-checked={delay === seconds}
                  className={`bw-delay-chip${delay === seconds ? ' is-on' : ''}`} onClick={() => { edit({ delay: seconds }); setNotice(''); }}>{broadcastDelayLabel(seconds)}</button>)}
              </div>
              <p id="bw-delay-hint" className="field-hint bw-delay-hint">{delay
                ? <>Stops stream sniping. In OBS, open <b>Settings → Advanced → Stream Delay</b>, tick Enable and set <b>{delay} seconds</b>. ArenaHub holds the score back by the same {broadcastDelayLabel(delay)}.</>
                : 'Players in the match can watch the live as it happens. Add a delay to stop stream sniping.'}</p>
            </fieldset>

            <ul className="bw-ready" aria-label="Ready to go live">
              {[
                { label: 'Live link', done: Boolean(source), note: source ? broadcastPlatformLabel(source) : 'Paste it above' },
                { label: 'Title', done: Boolean(title.trim()), note: title.trim() ? 'Set' : 'Add one' },
                { label: 'Thumbnail', done: thumbChoice === 'stream' || Boolean(uploaded), note: thumbChoice === 'custom' ? (uploaded ? 'Your picture' : 'Choose a picture') : 'From the live' },
                { label: 'Delay', done: true, note: broadcastDelayLabel(delay) },
              ].map(item => <li key={item.label} className={item.done ? 'is-done' : ''}>
                {item.done ? <CheckCircle2 size={18} aria-hidden="true" /> : <span className="bw-ready-dot" aria-hidden="true" />}
                <span>{item.label}</span><small>{item.note}</small>
              </li>)}
            </ul>
          </div>

          <div className="bw-side">
            <section className="bw-preview" aria-label="Broadcast preview">
              {previewing ? <BroadcastPlayer match={{ ...selected, streamUrl: source.embedUrl ?? undefined, broadcastLinks: source.embedUrl ? undefined : [{ platform: source.platform, url: source.url }] }} preview />
                : <div className="bw-preview-placeholder">
                  {artwork && <img src={artwork} alt="" />}
                  <span><Eye size={22} aria-hidden="true" /><strong>{source ? 'Opening preview…' : 'Preview appears when you paste a link'}</strong></span>
                </div>}
            </section>
            <fieldset className="bw-field bw-thumb-choice" disabled={disabled}>
              <legend>Thumbnail <span className="field-optional">Optional</span></legend>
              <div className="bw-thumb-options" role="radiogroup" aria-label="Thumbnail">
                <label className={`bw-thumb-option${thumbChoice === 'stream' ? ' is-on' : ''}`}>
                  <input type="radio" name="bw-thumb" className="sr-only" checked={thumbChoice === 'stream'} onChange={() => edit({ thumbChoice: 'stream' })} />
                  {liveThumb ? <img src={liveThumb} alt="" /> : artwork ? <img src={artwork} alt="" /> : <span className="bw-thumb-blank" aria-hidden="true" />}
                  <span><strong>Use the live's thumbnail</strong><small>{liveThumb ? 'From the YouTube live' : source ? `${broadcastPlatformLabel(source)} shares no picture, so the game artwork shows` : 'Picked up from the live link'}</small></span>
                </label>
                <label className={`bw-thumb-option${thumbChoice === 'custom' ? ' is-on' : ''}`}>
                  <input type="radio" name="bw-thumb" className="sr-only" checked={thumbChoice === 'custom'} onChange={() => edit({ thumbChoice: 'custom' })} />
                  {uploaded ? <img src={uploaded} alt="" /> : <span className="bw-thumb-blank" aria-hidden="true"><Upload size={16} /></span>}
                  <span><strong>Upload my own</strong><small>PNG, JPEG or WebP, wide works best</small></span>
                </label>
              </div>
              {thumbChoice === 'custom' && <label className="bw-thumbnail-upload">
                <span><Upload size={16} aria-hidden="true" />{uploading ? 'Uploading…' : uploaded ? 'Replace picture' : 'Choose picture'}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={disabled}
                  aria-label={uploaded ? 'Replace thumbnail picture' : 'Choose thumbnail picture'} aria-describedby="bw-thumbnail-hint"
                  onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; void chooseFile(file); }} />
              </label>}
              {thumbChoice === 'custom' && !uploaded && <p id="bw-thumbnail-hint" className="field-hint">Choose a picture, or switch back to the live's thumbnail.</p>}
            </fieldset>
          </div>
        </div>

        {children}
        {notice && <div ref={noticeRef} className="bw-live-confirm" role="status">
          <span className="bw-live-confirm-mark" aria-hidden="true"><Check size={18} /></span>
          <span className="bw-live-confirm-text"><strong><i className="bw-live-confirm-dot" aria-hidden="true" />{onAir ? "You're live" : 'Saved'}</strong><small>{notice}</small></span>
          {onAir && <a className="bw-live-confirm-link" href={workspaceHref('arena', 'live', { match: selected.id })}>See it <ArrowRight size={14} aria-hidden="true" /></a>}
        </div>}
        {error && <p className="module-error" role="alert">{error}</p>}
        <div className="bw-publish-actions">
          {hasDraft && <button type="button" className="arena-text-button bw-discard" disabled={disabled} onClick={() => setDiscardOpen(true)}>Discard draft</button>}
          {onAir && <a className="arena-outline" href={workspaceHref('arena', 'live', { match: selected.id })}>Viewer page <ArrowRight size={15} aria-hidden="true" /></a>}
          <button type="submit" className={`arena-primary${saved ? ' bw-saved' : ''}`} disabled={disabled || !source || (thumbChoice === 'custom' && !uploaded)}>
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : saved ? <Check size={16} aria-hidden="true" /> : <Radio size={16} aria-hidden="true" />}
            {busy ? (onAir ? 'Saving…' : 'Going live…') : saved ? 'Saved · Live' : onAir ? 'Save broadcast' : 'Go live'}
          </button>
        </div>
      </form>
    </Modal>
    <ConfirmModal isOpen={discardOpen} title="Discard broadcast draft?"
      description="This clears your unsaved broadcast edits for this match." confirmLabel="Discard draft" isDestructive
      onConfirm={() => { discard(); setDiscardOpen(false); setError(''); setNotice(''); }} onCancel={() => setDiscardOpen(false)} />
  </>;
}
