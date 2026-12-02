import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { apiUrl } from '../../lib/apiBase';
import { hasCampusEmail } from '../../lib/campusAccess';
import type { User, UserRole } from '../../lib/types';
import { ROLE_LABEL, STAFF_ROLES, summarizeUsers } from '../../lib/adminInsights';
import { firestoreService } from '../../lib/firestore';
import { ConfirmModal } from '../ui/ConfirmModal';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';
import { Ban, Check, ChevronRight, Eye, Lock, MessageSquare, PauseCircle, QrCode, RotateCcw, Search, Sparkles, Trash2, Users, X } from '../ui/Icons';
import { errorMessage } from '../../lib/errors';
import { StatusRing, type StatusPart } from '../three/StatusRing';
import './adminPoster.css';
import { UserRound } from '../ui/Icons';

type StatusFilter = 'all' | 'active' | 'suspended' | 'banned' | 'pending';
type RoleFilter = UserRole | 'all' | 'staff';
type Action = 'suspend' | 'ban' | 'restore' | 'qr' | 'remove';

const STATUS: Record<User['status'], { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  active: { label: 'Active', tone: 'success' }, suspended: { label: 'Suspended', tone: 'warning' }, banned: { label: 'Banned', tone: 'danger' },
};
/**
 * Where someone is in getting access. Campus accounts only need a verified email; personal-email
 * guests also need to join with a student's invite QR or code. Nobody waits on an admin.
 */
type Access = { pending: boolean; label: string; hint: string };
function accessOf(user: User, admitted: Set<string>, admissionsKnown: boolean): Access {
  const campus = hasCampusEmail(user.email);
  if (user.emailVerified === false) return { pending: true, label: 'Pending · verify email', hint: 'Signed up but has not opened the verification email yet.' };
  if (campus) return { pending: false, label: 'Campus', hint: 'Verified campus account.' };
  if (!admissionsKnown) return { pending: false, label: 'Guest', hint: 'Personal email.' };
  return admitted.has(user.id)
    ? { pending: false, label: 'Guest', hint: 'Joined with a student invite.' }
    : { pending: true, label: 'Pending · needs invite', hint: 'Personal email that has not entered a student invite QR or code yet.' };
}
const shortCollege = (name: string) => name.replace(/^College of /, '') || 'No college';
const joinedLabel = (user: User) => user.joinedAt ? new Date(user.joinedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : user.joinedDate;

/** Deletes the sign-in account and profile through the API (server/accountAdmin.ts); the rules forbid it from the browser. */
async function removeAccount(uid: string) {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in as an administrator.');
  let response: Response;
  try {
    response = await fetch(apiUrl(`/api/admin/users/${encodeURIComponent(uid)}`), { method: 'DELETE', headers: { Authorization: `Bearer ${await user.getIdToken()}` }, signal: AbortSignal.timeout(20_000) });
  } catch { throw new Error('The server could not be reached. Check the connection and try again.'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The account could not be removed.');
}

/** What this kind of account may do. Mirrors firestore.rules (campusStudent vs activeSpectator) and server/ai.ts. */
type Can = { id: string; label: string; icon: typeof Eye; on: boolean; note?: string };
function abilities(user: User, campus: boolean, staff: boolean): Can[] {
  const active = user.status === 'active';
  const invites = campus && (staff || user.spectatorInviteApproved !== false);
  return [
    { id: 'watch', label: 'Watch', icon: Eye, on: user.status !== 'banned' },
    { id: 'chat', label: 'Chat', icon: MessageSquare, on: campus && active, note: campus ? undefined : 'Read only' },
    { id: 'ai', label: 'Arena AI', icon: Sparkles, on: campus && active },
    { id: 'teams', label: 'Join teams', icon: Users, on: campus && active },
    { id: 'invite', label: 'Invite guests', icon: QrCode, on: invites && active },
  ];
}

export const UsersView: React.FC<{ users: User[] }> = ({ users }) => {
  const { showToast } = useToast();
  const [status, setStatus] = useState<StatusFilter>('all');
  const [role, setRole] = useState<RoleFilter>('all');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [action, setAction] = useState<{ user: User; type: Action } | null>(null);

  const summary = useMemo(() => summarizeUsers(users, Date.now()), [users]);
  // Which personal-email accounts have joined with a student invite (admins can list admissions).
  const [admitted, setAdmitted] = useState<Set<string> | null>(null);
  // Guest uid -> the student who invited them (older admissions do not record it).
  const [invitedBy, setInvitedBy] = useState<Map<string, string>>(new Map());
  useEffect(() => onSnapshot(collection(db, 'spectatorAdmissions'), snap => {
    setAdmitted(new Set(snap.docs.map(d => d.id)));
    setInvitedBy(new Map(snap.docs.flatMap(d => typeof d.data().issuer === 'string' ? [[d.id, d.data().issuer as string] as [string, string]] : [])));
  }, () => setAdmitted(null)), []);
  const access = (user: User) => accessOf(user, admitted || new Set(), admitted !== null);
  const pendingCount = users.filter(user => access(user).pending).length;
  const parts: StatusPart[] = [
    { id: 'active', label: 'Active', value: summary.active, tone: 'success' },
    { id: 'suspended', label: 'Suspended', value: summary.suspended, tone: 'warning' },
    { id: 'banned', label: 'Banned', value: summary.banned, tone: 'danger' },
  ];
  const needle = search.trim().toLowerCase();
  const shown = users.filter(user => (status === 'all' || (status === 'pending' ? access(user).pending : user.status === status))
    && (role === 'all' || (role === 'staff' ? STAFF_ROLES.includes(user.role) : user.role === role))
    && (!needle || `${user.name} ${user.email} ${user.collegeName}`.toLowerCase().includes(needle)));
  const person = users.find(user => user.id === openId) || null;
  const roleChips: { id: RoleFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Everyone', count: users.length },
    { id: 'staff', label: 'Staff', count: summary.staff },
    ...summary.roles.filter(item => !STAFF_ROLES.includes(item.role)).map(item => ({ id: item.role as RoleFilter, label: ROLE_LABEL[item.role] || item.role, count: item.count })),
  ];

  async function confirm() {
    if (!action) return;
    const { user, type } = action;
    try {
      if (type === 'remove') {
        await removeAccount(user.id);
        setOpenId(null);
        showToast(`${user.name} was removed from ArenaHub.`, 'success');
      } else if (type === 'qr') {
        const approved = user.spectatorInviteApproved === false;
        await updateDoc(doc(db, 'users', user.id), { spectatorInviteApproved: approved });
        showToast(approved ? `${user.name} can invite guests again.` : `${user.name} can no longer invite guests.`, 'success');
      } else {
        const next = type === 'ban' ? 'banned' : type === 'suspend' ? 'suspended' : 'active';
        await firestoreService.updateUserStatus(user.id, next);
        showToast(type === 'restore' ? `${user.name} restored.` : `${user.name} ${next}.`, type === 'restore' ? 'success' : 'info');
      }
    } catch (error) { showToast(errorMessage(error, 'The account could not be updated.'), 'error'); throw error; }
    setAction(null);
  }

  // Short titles: the name goes in the line under it, so a long name never turns the title into three shouting lines.
  const copy: Record<Action, (user: User) => { title: string; body: string; label: string; danger: boolean }> = {
    suspend: user => ({ title: 'Suspend this account?', body: `${user.name} cannot chat or join a team until restored.`, label: 'Suspend', danger: true }),
    ban: user => ({ title: 'Ban this account?', body: `${user.name} loses all access to ArenaHub. You can restore them later.`, label: 'Ban', danger: true }),
    restore: user => ({ title: 'Restore this account?', body: `${user.name} becomes active again.`, label: 'Restore', danger: false }),
    qr: user => user.spectatorInviteApproved !== false
      ? { title: 'Stop guest invites?', body: `${user.name}'s invite QR and code stop working at once. Guests they already invited keep watching.`, label: 'Stop invites', danger: true }
      : { title: 'Allow guest invites?', body: `${user.name}'s invite QR and code work again.`, label: 'Allow invites', danger: false },
    remove: user => ({ title: 'Remove this account?', body: `Deletes ${user.name}'s account, sign-in and Arena AI chats. Chat messages and team history stay. They can sign up again, so Ban instead to keep them out.`, label: 'Remove account', danger: true }),
  };
  const dialog = action ? copy[action.type](action.user) : null;

  return (
    <div className="adp">
      <header className="adp-head">
        <span className="adp-giant" aria-hidden="true">Players</span>
        <div className="adp-title">
          <h2><span className="adp-count">{summary.total}</span> <span className="is-thin">accounts</span></h2>
          <p>{summary.newThisWeek ? `+${summary.newThisWeek} this week` : `${summary.colleges.length} colleges`}</p>
        </div>
      </header>

      <section className="adp-people-hero" aria-label="Accounts by status">
        <StatusRing parts={parts} total={summary.total} caption="accounts" selected={status === 'all' ? null : status}
          onSelect={id => setStatus(status === id ? 'all' : id as StatusFilter)} />
        <nav className="adp-stat-list" aria-label="Filter accounts by status">
          <button type="button" className="adp-stat" aria-pressed={status === 'all' && role === 'all'} onClick={() => { setStatus('all'); setRole('all'); }}>
            <span className="adp-dot is-neutral" aria-hidden="true" /><span>All</span><strong>{summary.total}</strong>
          </button>
          {parts.map(part => <button key={part.id} type="button" className={`adp-stat is-${part.tone}`} aria-pressed={status === part.id}
            onClick={() => setStatus(status === part.id ? 'all' : part.id as StatusFilter)}>
            <span className="adp-dot" aria-hidden="true" /><span>{part.label}</span><strong>{part.value}</strong>
          </button>)}
          <button type="button" className="adp-stat is-info" aria-pressed={status === 'pending'} title="Accounts still verifying their email or entering a student invite"
            onClick={() => setStatus(status === 'pending' ? 'all' : 'pending')}>
            <span className="adp-dot" aria-hidden="true" /><span>Pending</span><strong>{pendingCount}</strong>
          </button>
          <button type="button" className="adp-stat is-brand" aria-pressed={role === 'staff'} onClick={() => setRole(role === 'staff' ? 'all' : 'staff')}>
            <span className="adp-dot" aria-hidden="true" /><span>Staff</span><strong>{summary.staff}</strong>
          </button>
        </nav>
      </section>

      <div className="adp-toolbar">
        <div className="ah-chips" role="group" aria-label="Filter by role">
          {roleChips.map(chip => <button key={chip.id} type="button" className="ah-chip" aria-pressed={role === chip.id} onClick={() => setRole(chip.id)}>
            {chip.label} <span className="ah-chip-count">{chip.count}</span>
          </button>)}
        </div>
        <label className="page-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label="Search users" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name, email or college" />
        </label>
      </div>

      <p className="adp-results" role="status">{shown.length} of {users.length}{status !== 'all' || role !== 'all' || needle ? <button type="button" className="arena-text-button" onClick={() => { setStatus('all'); setRole('all'); setSearch(''); }}>Clear <X size={13} aria-hidden="true" /></button> : null}</p>

      {shown.length ? <ul className="adp-people" aria-label="Registered accounts">
        {shown.map(user => {
          const s = STATUS[user.status] || STATUS.active;
          const staff = STAFF_ROLES.includes(user.role);
          const a = access(user);
          return <li key={user.id}>
            <button type="button" className="adp-person" aria-haspopup="dialog" onClick={() => setOpenId(user.id)}>
              <span className={`adp-avatar${staff ? ' is-staff' : ''}`} aria-hidden="true">{user.avatarInitials}<i className={`is-${s.tone}`} /></span>
              <span className="adp-person-name"><strong>{user.name}</strong><small>{user.email}</small></span>
              <span className="adp-person-college">{shortCollege(user.collegeName)}</span>
              <span className={`adp-pill is-${a.pending ? 'info' : s.tone}`} title={a.pending ? a.hint : undefined}>{a.pending ? a.label : s.label}</span>
              <span className={`adp-pill${staff ? ' is-brand' : ''}`}>{staff || user.role !== 'user' ? ROLE_LABEL[user.role] || user.role : hasCampusEmail(user.email) ? 'Student' : 'Guest'}</span>
              <ChevronRight size={18} className="adp-log-go" aria-hidden="true" />
            </button>
          </li>;
        })}
      </ul> : <p className="adp-empty">{users.length ? 'No one matches.' : 'No accounts yet.'}</p>}

      <Modal icon={<UserRound size={22} />} open={Boolean(person) && !action} title={person?.name || 'Account'} onClose={() => setOpenId(null)} className="feature-dialog adp-account-dialog">
        {person && (() => {
          const s = STATUS[person.status] || STATUS.active;
          const staff = STAFF_ROLES.includes(person.role);
          const campus = hasCampusEmail(person.email);
          const kind = staff || person.role !== 'user' ? ROLE_LABEL[person.role] || person.role : campus ? 'Student' : 'Guest';
          const a = access(person);
          const inviter = !campus ? users.find(u => u.id === invitedBy.get(person.id)) : undefined;
          const self = auth.currentUser?.uid === person.id;
          const canToggleInvites = campus && !staff && person.status === 'active';
          return <div className="adp-account">
            <div className="adp-account-top">
              <span className={`adp-avatar is-lg${staff ? ' is-staff' : ''}`} aria-hidden="true">{person.avatarInitials}<i className={`is-${s.tone}`} /></span>
              <div className="adp-account-id">
                <p className="adp-card-email">{person.email}</p>
                <div className="adp-card-pills">
                  <span className={`adp-pill is-${s.tone}`}>{s.label}{person.status === 'suspended' && person.suspendedUntil ? ` · ${person.suspendedUntil}` : ''}</span>
                  <span className={`adp-pill${staff ? ' is-brand' : ''}`}>{kind}</span>
                  {a.pending && <span className="adp-pill is-info">{a.label}</span>}
                </div>
              </div>
            </div>

            <dl className="adp-account-facts">
              <div><dt>College</dt><dd>{person.collegeName || 'No college'}</dd></div>
              <div><dt>Joined</dt><dd>{joinedLabel(person)}</dd></div>
              {!campus && <div className="is-wide"><dt>Invited by</dt><dd>{inviter ? inviter.name : a.pending ? 'Not yet' : 'Not recorded'}</dd></div>}
            </dl>

            <section className="adp-can" aria-label="What this account can do">
              <h3>{campus ? 'Can' : 'Guest access'}</h3>
              <ul>
                {abilities(person, campus, staff).map(item => {
                  const Icon = item.icon;
                  const toggle = item.id === 'invite' && canToggleInvites;
                  const body = <>
                    <Icon size={18} aria-hidden="true" />
                    <span>{item.label}</span>
                    {toggle ? <span className="adp-switch" aria-hidden="true"><i /></span>
                      : item.on ? <Check size={16} className="adp-can-mark" aria-label="Allowed" />
                      : item.note ? <small>{item.note}</small> : <Lock size={15} className="adp-can-mark" aria-label="Not allowed" />}
                  </>;
                  return <li key={item.id} className={item.on ? 'is-on' : item.note ? 'is-partial' : 'is-off'}>
                    {toggle ? <button type="button" role="switch" aria-checked={item.on} title={item.on ? 'Stop this student inviting guests' : 'Let this student invite guests'}
                      onClick={() => setAction({ user: person, type: 'qr' })}>{body}</button> : <div>{body}</div>}
                  </li>;
                })}
              </ul>
            </section>

            <div className="adp-card-actions">
              {person.status === 'active' ? <>
                <button type="button" className="adp-act is-remove" disabled={self} onClick={() => setAction({ user: person, type: 'suspend' })}><PauseCircle size={18} aria-hidden="true" /><span>Suspend</span></button>
                <button type="button" className="adp-act is-ban" disabled={self} onClick={() => setAction({ user: person, type: 'ban' })}><Ban size={18} aria-hidden="true" /><span>Ban</span></button>
              </> : <button type="button" className="adp-act is-restore" onClick={() => setAction({ user: person, type: 'restore' })}><RotateCcw size={18} aria-hidden="true" /><span>Restore</span></button>}
            </div>
            {staff || self
              ? <p className="adp-note">{self ? 'This is your account.' : 'Staff roles are set by the project administrator.'}</p>
              : <button type="button" className="adp-delete" onClick={() => setAction({ user: person, type: 'remove' })}><Trash2 size={16} aria-hidden="true" />Remove from ArenaHub</button>}
          </div>;
        })()}
      </Modal>

      <ConfirmModal
        isOpen={Boolean(action)}
        title={dialog?.title || ''}
        description={dialog?.body || ''}
        confirmLabel={dialog?.label || 'Confirm'}
        isDestructive={dialog?.danger}
        onConfirm={confirm}
        onCancel={() => setAction(null)}
      />
    </div>
  );
};
