import { CAMPUS_SHORT_NAME } from '../../lib/institution';
import React, { useEffect, useState } from 'react';
import { currentStudentInvite, formatInviteCode, INVITE_DURATION } from '../../lib/campusAccess';
import type { User } from 'firebase/auth';
import { Check, CheckCircle2, Copy, Link2, Maximize2, QrCode, Send, X, XCircle } from '../ui/Icons';
import { InvitePass } from '../three/InvitePass';
import { Modal } from '../ui/Modal';

/** What an invited guest (personal email, no campus account) gets, as shown to the student inviting them. */
export const GUEST_CAN = ['Watch live matches', 'Read match chat', 'Brackets, schedule and teams'];
export const GUEST_CANNOT = ['Post in chat', 'Arena AI', 'Fair play reports', 'Invite other guests'];

const STEPS = [
  ['Scan', 'They scan the QR, open the link, or type the code.'],
  ['Sign up', 'Any personal email or Google account.'],
  ['Verify', 'They confirm their email, then they are in.'],
] as const;

export function StudentInviteCard({ user }: { user: User }) {
  const [invite, setInvite] = useState<{ url: string; code: string; expiresAt: number; image: string; large: string } | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [present, setPresent] = useState(false);

  useEffect(() => {
    let active = true;
    let refresh: ReturnType<typeof setTimeout> | undefined;
    let countdown: ReturnType<typeof setInterval> | undefined;
    setInvite(null);
    setError('');
    setNotice('');
    currentStudentInvite(user).then(async next => {
      const { toDataURL } = await import('qrcode');
      const [image, large] = await Promise.all([toDataURL(next.url, { width: 448, margin: 2 }), toDataURL(next.url, { width: 720, margin: 3 })]);
      if (!active) return;
      const tick = () => setRemaining(Math.max(0, Math.ceil((next.expiresAt - Date.now()) / 1000)));
      tick();
      setInvite({ ...next, image, large });
      countdown = setInterval(tick, 1000);
      refresh = setTimeout(() => setAttempt(value => value + 1), Math.max(0, next.expiresAt - Date.now()) + 1500);
    }).catch(() => {
      if (active) setError(`Could not load your invite. Check your connection and ${CAMPUS_SHORT_NAME} account, then retry.`);
    });
    return () => {
      active = false;
      clearTimeout(refresh);
      clearInterval(countdown);
    };
  }, [user, attempt]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2600);
    return () => clearTimeout(timer);
  }, [notice]);

  const copy = async (value: string, done: string) => {
    try { await navigator.clipboard.writeText(value); setNotice(done); }
    catch { setNotice('Copy failed. You can still show the QR.'); }
  };
  const share = async () => {
    if (!invite) return;
    try { await navigator.share({ title: 'Watch with me on ArenaHub', text: `Join me on ArenaHub as a guest. Code ${formatInviteCode(invite.code)} works for ${Math.max(1, Math.round(remaining / 60))} more minutes.`, url: invite.url }); }
    catch { /* Closing the share sheet is not an error. */ }
  };
  const live = invite && remaining > 0;
  const progress = live ? Math.min(1, remaining * 1000 / INVITE_DURATION) : 0;
  const clock = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return <section className="stg-invite" aria-labelledby="stg-invite-title">
    <div className="stg-invite-main">
      <div className="stg-invite-visual">
        {live ? <InvitePass image={invite.image} code={invite.code} progress={progress} alt="Scan this QR to open ArenaHub guest sign-up" />
          : <div className="stg-pass is-loading" role="status">{error ? <QrCode size={40} aria-hidden="true" /> : <span className="stg-pass-spinner" aria-hidden="true" />}<span className="sr-only">{error ? 'Invite unavailable' : 'Loading a current invitation'}</span></div>}
      </div>
      <div className="stg-invite-copy">
        <h2 id="stg-invite-title" className="stg-h2">Invite <span className="is-thin">a friend</span></h2>
        <p className="stg-lede">Friends without a {CAMPUS_SHORT_NAME} account can watch as your guest.</p>
        {error ? <div className="stg-invite-error">
          <p className="module-error" role="alert">{error}</p>
          <button type="button" className="arena-outline" onClick={() => setAttempt(value => value + 1)}>Retry</button>
        </div> : live ? <>
          <button type="button" className="stg-code" onClick={() => void copy(formatInviteCode(invite.code), 'Code copied.')} aria-label={`Invite code ${invite.code.split('').join(' ')}. Copy code`}>
            <span>{formatInviteCode(invite.code)}</span><Copy size={18} aria-hidden="true" />
          </button>
          <div className="stg-timer" role="timer" aria-label={`New code in ${clock}`}>
            <span className="stg-timer-bar" aria-hidden="true"><i style={{ transform: `scaleX(${progress})` }} /></span>
            <span><b>{clock}</b> until a new code</span>
          </div>
          <div className="stg-invite-actions">
            <button type="button" className="arena-primary" onClick={() => setPresent(true)}><Maximize2 size={16} aria-hidden="true" />Show QR</button>
            {canShare && <button type="button" className="arena-outline" onClick={() => void share()}><Send size={16} aria-hidden="true" />Share</button>}
            <button type="button" className="arena-outline" onClick={() => void copy(invite.url, 'Invite link copied.')}><Link2 size={16} aria-hidden="true" />Copy link</button>
          </div>
        </> : <p className="stg-lede" role="status">Getting a fresh code…</p>}
        <p className={`stg-toast${notice ? ' is-on' : ''}`} role="status">{notice && <><Check size={15} aria-hidden="true" />{notice}</>}</p>
      </div>
    </div>

    <ol className="stg-steps" aria-label="How a guest joins">
      {STEPS.map(([title, body], index) => <li key={title}><span className="stg-step-n">{String(index + 1).padStart(2, '0')}</span><strong>{title}</strong><p>{body}</p></li>)}
    </ol>

    <div className="stg-rights">
      <div className="stg-rights-col is-yes"><p>Guests can</p><ul>{GUEST_CAN.map(item => <li key={item}><CheckCircle2 size={15} aria-hidden="true" />{item}</li>)}</ul></div>
      <div className="stg-rights-col is-no"><p>Guests can’t</p><ul>{GUEST_CANNOT.map(item => <li key={item}><XCircle size={15} aria-hidden="true" />{item}</li>)}</ul></div>
    </div>

    <Modal icon={<QrCode size={22} />} open={present && !!live} onClose={() => setPresent(false)} title="Scan to join ArenaHub" description={live ? `Code ${formatInviteCode(invite.code)} · ${clock} left` : undefined} className="stg-present">
      {live && <div className="stg-present-body">
        <img src={invite.large} width="360" height="360" alt="Large QR to open ArenaHub guest sign-up" />
        <p className="stg-present-code">{formatInviteCode(invite.code)}</p>
        <button type="button" className="arena-outline" onClick={() => setPresent(false)}><X size={16} aria-hidden="true" />Done</button>
      </div>}
    </Modal>
  </section>;
}
