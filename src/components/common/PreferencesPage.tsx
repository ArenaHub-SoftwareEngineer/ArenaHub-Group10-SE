import React, { useEffect, useRef, useState } from 'react';
import { Pencil, ArrowUpRight, UserRound, ShieldCheck, Palette, Loader2, QrCode, Bell, Mail, KeyRound, Building2, Crown, Monitor, Layers, Zap, MessageSquare, CheckCircle2, AlertCircle } from '../ui/Icons';
import { alertState, setSystemAlerts, type AlertState } from '../../lib/systemAlerts';
import { doc, updateDoc } from 'firebase/firestore';
import { EmailAuthProvider, reauthenticateWithCredential, sendPasswordResetEmail, verifyBeforeUpdateEmail } from 'firebase/auth';
import { User } from '../../lib/types';
import { useAuth, makeInitials } from '../../lib/authContext';
import { auth, db } from '../../lib/firebase';
import { validateEmail, validateProfile } from '../../lib/profileValidation';
import { hasCampusEmail } from '../../lib/campusAccess';
import { StudentInviteCard } from './StudentInviteCard';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';
import { Req } from '../ui/Req';
import { sendWithReturn } from '../../lib/emailLinks';
import '../admin/adminPoster.css';
import './settingsPoster.css';

type Editor = 'profile' | 'email' | 'password' | null;
type Section = 'profile' | 'security' | 'appearance' | 'alerts' | 'invite';
function read(key: string) { try { return localStorage.getItem(key) === 'true'; } catch { return false; } }

/** Other pages (Help's "Invite a friend") open Settings on a given section through this key. */
export const SETTINGS_SECTION_KEY = 'arenahub_settings_section';
export function openSettingsSection(section: Section) { try { sessionStorage.setItem(SETTINGS_SECTION_KEY, section); } catch { /* Opens on Profile. */ } }
function takeSection(): Section | null {
  try { const value = sessionStorage.getItem(SETTINGS_SECTION_KEY) as Section | null; sessionStorage.removeItem(SETTINGS_SECTION_KEY); return value; } catch { return null; }
}

/** An on/off switch that applies at once (no Save step). */
function Switch({ checked, onChange, label, busy = false }: { checked: boolean; onChange: (next: boolean) => void; label: string; busy?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={busy} className="stg-switch" onClick={() => onChange(!checked)}><i aria-hidden="true" /></button>;
}

/** One setting: icon tile, title and current value, then its control on the right. */
function Row({ icon: Icon, title, detail, children, tone = 'brand' }: { icon: React.ComponentType<{ size?: number }>; title: string; detail: React.ReactNode; children?: React.ReactNode; tone?: string }) {
  return <div className={`stg-row is-${tone}`}>
    <span className="stg-row-icon" aria-hidden="true"><Icon size={18} /></span>
    <div className="stg-row-copy"><strong>{title}</strong><p>{detail}</p></div>
    {children && <div className="stg-row-control">{children}</div>}
  </div>;
}

function SystemAlertsRow() {
  const [state, setState] = useState<AlertState>(alertState), [busy, setBusy] = useState(false);
  const detail = {
    unsupported: 'This browser cannot show system notifications. Updates still arrive in the bell.',
    denied: 'Blocked in this browser. Allow notifications in the site settings (the icon left of the address), then turn this on.',
    off: 'Pop-ups for new updates while ArenaHub is open in another tab. This browser only.',
    on: 'On for this browser while ArenaHub is open in a tab.',
  }[state];
  return <Row icon={Bell} title="System notifications" detail={<span role="status">{busy ? 'Asking the browser…' : detail}</span>} tone={state === 'on' ? 'success' : state === 'denied' ? 'warning' : 'brand'}>
    {(state === 'on' || state === 'off') && <Switch checked={state === 'on'} busy={busy} label="System notifications"
      onChange={async next => { setBusy(true); try { setState(await setSystemAlerts(next)); } finally { setBusy(false); } }} />}
  </Row>;
}

export function PreferencesPage({ user, onSignIn, inDialog = false }: { user: User; onSignIn?: () => void; inDialog?: boolean }) {
  const { firebaseUser, ahUser } = useAuth();
  const { showToast } = useToast();
  const [editor, setEditor] = useState<Editor>(null);
  const [name, setName] = useState(user.name);
  const [campus, setCampus] = useState(user.collegeName || '');
  const [email, setEmail] = useState(user.email);
  const [password, setPassword] = useState('');
  const [reduced, setReduced] = useState(() => read('arenahub_reduced_motion'));
  const [compact, setCompact] = useState(() => read('arenahub_compact_layout'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const guest = !firebaseUser || firebaseUser.isAnonymous;
  const campusMember = hasCampusEmail(firebaseUser?.email);
  const passwordAccount = firebaseUser?.providerData.some(p => p.providerId === 'password');
  const googleAccount = firebaseUser?.providerData.some(p => p.providerId === 'google.com');
  const canInvite = !!firebaseUser?.emailVerified && ahUser?.status === 'active' && ahUser.spectatorInviteApproved !== false && campusMember;
  const sections: Array<{ id: Section; label: string; icon: React.ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }> }> = [
    { id: 'profile', label: 'Profile', icon: UserRound },
    ...(!guest ? [{ id: 'security' as const, label: 'Sign-in', icon: ShieldCheck }] : []),
    ...(canInvite ? [{ id: 'invite' as const, label: 'Invite', icon: QrCode }] : []),
    { id: 'appearance', label: 'Display', icon: Palette },
    { id: 'alerts', label: 'Alerts', icon: Bell },
  ];
  const [section, setSection] = useState<Section>(() => takeSection() || 'profile');
  const current = sections.some(item => item.id === section) ? section : 'profile';
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const close = () => { if (!busy) { setEditor(null); setPassword(''); setError(''); } };
  const open = (next: Editor) => {
    setName(user.name); setCampus(user.collegeName || ''); setEmail(user.email);
    setPassword(''); setError(''); setNotice(''); setEditor(next);
  };
  const applyDisplay = (key: 'arenahub_reduced_motion' | 'arenahub_compact_layout', value: boolean) => {
    if (key === 'arenahub_reduced_motion') { setReduced(value); document.documentElement.dataset.motion = value ? 'reduced' : 'full'; }
    else { setCompact(value); document.documentElement.dataset.density = value ? 'compact' : 'comfortable'; }
    try { localStorage.setItem(key, String(value)); } catch { setNotice('Applied for this visit. Browser storage is unavailable.'); }
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!firebaseUser || guest) { setError('Sign in with a registered account to edit your profile.'); return; }
    const validation = editor === 'profile' ? validateProfile(name, campus) : editor === 'email' ? validateEmail(email) : null;
    if (validation) { setError(validation); return; }
    if (editor === 'email' && email.trim().toLowerCase() === firebaseUser.email?.toLowerCase()) { setError('Enter a different email address.'); return; }
    setBusy(true);
    try {
      if (editor === 'profile') {
        await updateDoc(doc(db, 'users', firebaseUser.uid), { name: name.trim(), collegeName: campus.trim(), avatarInitials: makeInitials(name.trim()) });
        setNotice('Profile saved.'); showToast('Profile saved.');
      } else if (editor === 'email') {
        if (passwordAccount) {
          if (!password) { setError('Enter your current password to confirm this change.'); return; }
          await reauthenticateWithCredential(firebaseUser, EmailAuthProvider.credential(firebaseUser.email!, password));
        }
        const address = email.trim().toLowerCase(); await sendWithReturn(settings => verifyBeforeUpdateEmail(firebaseUser, address, settings), 'email-changed');
        setNotice('Verification sent to your new address. Follow the link, then sign in again.'); showToast('Verification email sent.');
      } else if (editor === 'password') {
        if (!firebaseUser.email) throw new Error('missing-email');
        const address = firebaseUser.email; await sendWithReturn(settings => sendPasswordResetEmail(auth, address, settings), 'password-reset');
        setNotice('Reset link sent. Check your inbox.'); showToast('Reset link sent. Check your inbox.');
      }
      setEditor(null); setPassword('');
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(code === 'auth/requires-recent-login' ? 'Sign out and sign in again, then retry this change.' :
        code === 'auth/invalid-credential' || code === 'auth/wrong-password' ? 'Your current password is incorrect.' :
        code === 'auth/email-already-in-use' ? 'That email address is already in use.' :
        code === 'auth/too-many-requests' ? 'Too many attempts. Please wait before trying again.' :
        code === 'permission-denied' ? 'Your profile could not be saved. Check your account access and try again.' :
        'The change could not be completed. Check your connection and try again.');
    } finally { setBusy(false); }
  };
  const edit = (next: Editor, label = 'Edit') => <button type="button" className="settings-edit" onClick={() => open(next)}>{label}<Pencil size={13} aria-hidden="true" /></button>;
  const role = user.role.replace('-', ' ');
  const verified = !!firebaseUser?.emailVerified;

  const panel = {
    profile: guest ? <Row icon={UserRound} title="You’re exploring as a visitor" detail="Sign in to save a name, campus and account details.">
      <button type="button" className="settings-edit" onClick={onSignIn}>Sign in <ArrowUpRight size={14} aria-hidden="true" /></button>
    </Row> : <>
      <Row icon={UserRound} title="Display name" detail={user.name}>{edit('profile')}</Row>
      <Row icon={Building2} title={campusMember ? 'Campus affiliation' : 'Affiliation'} detail={user.collegeName || 'Add your campus'}>{edit('profile')}</Row>
      <Row icon={Crown} title="Account role" detail={campusMember ? 'Assigned by your tournament administrator.' : 'Invited guest. A student invited you to watch.'} tone={campusMember ? 'violet' : 'info'}>
        <span className="stg-pill">{campusMember ? role : 'Guest'}</span>
      </Row>
    </>,
    security: <>
      <Row icon={Mail} title="Email address" detail={<>{user.email} <span className={`stg-inline-pill ${verified ? 'is-ok' : 'is-warn'}`}>{verified ? <CheckCircle2 size={12} aria-hidden="true" /> : <AlertCircle size={12} aria-hidden="true" />}{verified ? 'Verified' : 'Not verified'}</span></>}>{edit('email', 'Change')}</Row>
      {passwordAccount
        ? <Row icon={KeyRound} title="Password" detail="We email you a secure reset link.">{edit('password', 'Reset')}</Row>
        : <Row icon={KeyRound} title="Connected sign-in" detail={googleAccount ? 'Google manages your password.' : 'Your sign-in provider manages your password.'} tone="success"><span className="stg-pill is-success">{googleAccount ? 'Google' : 'Connected'}</span></Row>}
    </>,
    appearance: <>
      <Row icon={Zap} title="Reduce motion" detail={reduced ? 'Effects and 3D hold still.' : 'Full motion and 3D.'}><Switch checked={reduced} label="Reduce motion" onChange={value => applyDisplay('arenahub_reduced_motion', value)} /></Row>
      <Row icon={Layers} title="Compact layout" detail={compact ? 'Tighter spacing, more on screen.' : 'Comfortable spacing.'}><Switch checked={compact} label="Compact layout" onChange={value => applyDisplay('arenahub_compact_layout', value)} /></Row>
      <Row icon={Monitor} title="Stream quality" detail="Change quality and captions from the player’s own settings button while you watch." tone="info" />
    </>,
    alerts: <>
      <SystemAlertsRow />
      <Row icon={MessageSquare} title="Inbox" detail="Match updates, roster decisions and Fair play reviews always arrive in the bell." tone="info" />
    </>,
    invite: canInvite && firebaseUser ? <StudentInviteCard user={firebaseUser} /> : null,
  }[current];

  const tabList = <div className={inDialog ? 'stg-tabs is-dialog' : 'stg-tabs'} role="tablist" aria-label="Settings sections">
    {sections.map(({ id, label, icon: Icon }, index) => <button key={id} ref={node => { tabs.current[index] = node; }} type="button" role="tab" id={`stg-tab-${id}`} aria-controls="stg-panel"
      aria-selected={current === id} tabIndex={current === id ? 0 : -1} className={id === 'invite' ? 'is-invite' : undefined}
      onClick={() => setSection(id)} onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const last = sections.length - 1;
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? last : (index + (event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : last)) % sections.length;
        setSection(sections[next].id); tabs.current[next]?.focus();
      }}>
      <Icon size={16} aria-hidden="true" /><span>{label}</span>
    </button>)}
  </div>;

  return <div className={`${inDialog ? 'settings-workspace stg is-dialog' : 'module-page settings-page adp stg'}`}>
    {!inDialog && <header className="adp-head">
      <span className="adp-giant" aria-hidden="true">Settings</span>
      <div className="adp-title">
        <h1>Your <span className="is-thin">setup</span></h1>
        <p>Profile, sign-in, display and alerts{canInvite ? ', plus guest invites' : ''}.</p>
      </div>
    </header>}

    {!inDialog && !guest && <section className="stg-hero" aria-label="Your account">
      <span className="stg-avatar" aria-hidden="true">{user.avatarInitials || makeInitials(user.name)}</span>
      <div className="stg-hero-copy">
        <strong>{user.name}</strong>
        <span>{user.email}</span>
      </div>
      <div className="stg-hero-pills">
        <span className={`stg-pill ${campusMember ? 'is-violet' : 'is-info'}`}>{campusMember ? role : 'Guest'}</span>
        <span className={`stg-pill ${verified ? 'is-success' : 'is-warning'}`}>{verified ? 'Verified' : 'Not verified'}</span>
      </div>
      {canInvite && current !== 'invite' && <button type="button" className="arena-primary stg-hero-cta" onClick={() => setSection('invite')}><QrCode size={16} aria-hidden="true" />Invite a friend</button>}
    </section>}

    {tabList}
    {notice && <p className="stg-notice" role="status"><CheckCircle2 size={16} aria-hidden="true" />{notice}</p>}
    <section key={current} id="stg-panel" role="tabpanel" aria-labelledby={`stg-tab-${current}`} className={`stg-panel${current === 'invite' ? ' is-invite' : ''}`}>
      {panel}
    </section>

    <Modal icon={<Pencil size={22} />} open={editor !== null} busy={busy} onClose={close}
      title={editor === 'profile' ? 'Edit your profile' : editor === 'email' ? 'Change email address' : 'Reset your password'}
      description={editor === 'profile' ? 'Your name and campus appear across your arena workspace.' : editor === 'email' ? 'Verify your new address before it replaces your current sign-in email.' : 'We’ll send a secure reset link to your account email.'}>
      <form className="module-form" onSubmit={save}>
        {editor === 'profile' && <><label><Req>Display name</Req><input autoFocus required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></label><label><Req>{campusMember ? 'Campus affiliation' : 'Affiliation'}</Req><input required minLength={2} maxLength={160} value={campus} onChange={e => setCampus(e.target.value)} /></label></>}
        {editor === 'email' && <><label><Req>New email address</Req><input autoFocus required type="email" maxLength={254} autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>{passwordAccount && <label><Req>Current password</Req><input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>}</>}
        {editor === 'password' && <div className="module-notice">Send the reset link to <strong>{user.email}</strong>.</div>}
        {error && <p className="module-error" role="alert">{error}</p>}
        <footer className="dialog-actions"><button type="button" disabled={busy} className="arena-outline" onClick={close}>Cancel</button><button type="submit" disabled={busy} className="arena-primary">{busy && <Loader2 size={14} className="animate-spin" />}{busy ? 'Saving…' : editor === 'password' ? 'Send reset link' : editor === 'email' ? 'Send verification' : 'Save changes'}</button></footer>
      </form>
    </Modal>
  </div>;
}
