import React, { useState } from 'react';
import { UserPlus, RefreshCw, KeyRound, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import { formatIstDate } from '../../utils/formatters';

const ROLES = [
  { id: 'OWNER', label: 'Owner', desc: 'Full access' },
  { id: 'EDITOR', label: 'Editor', desc: 'Editorial & publishing' },
  { id: 'VIEWER', label: 'Viewer', desc: 'Read-only access' },
];
const ROLE_LABELS = { OWNER: 'Owner', EDITOR: 'Editor', VIEWER: 'Viewer' };
const METHODS = { otp_password_success: "Email OTP + password", gmail_email_success: 'Gmail OTP', gmail_totp_success: 'Authenticator', email_success: 'Password + email OTP', email_rejected: 'Email code rejected', success: 'Password', password_rejected: 'Password rejected', totp_success: 'Password + TOTP', totp_rejected: 'TOTP rejected' };
const card = 'rounded-xl border border-[var(--divider)] bg-[var(--vd-surface)] overflow-hidden';
const field = 'w-full rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-3 py-2.5 outline-violet-500';
const head = 'border-b border-[var(--divider)] text-left text-xs font-bold uppercase tracking-wide text-[var(--text-muted)] [&>th]:px-4 [&>th]:py-3';
const row = 'border-b last:border-0 border-[var(--divider)] [&>td]:px-4 [&>td]:py-3';

export default function UsersPage({
  data,
  currentRole = 'VIEWER',
  onCreateUser,
  onRevokeInvite,
  onUpdateRole,
  onToggleStatus,
  onRefresh,
}) {
  const users = Array.isArray(data) ? data : (data?.users ?? []);
  const invites = Array.isArray(data?.invites) ? data.invites : [];
  const history = Array.isArray(data?.history) ? data.history : [];
  const isOwner = ['OWNER', 'SUPER_ADMIN'].includes(String(currentRole || '').toUpperCase());

  const [email, setEmail] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [feedback, setFeedback] = useState('');

  const createUser = async event => {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setFeedback('');
    try {
      const result = await onCreateUser(email.trim().toLowerCase());
      if (result?.id) {
        setFeedback(result.email + ' is approved. They can enter their Gmail address at /admin to finish setup.');
        setEmail('');
      }
    } finally {
      setCreating(false);
    }
  };

  const runUserAction = async (key, fn) => {
    setBusyId(key);
    setFeedback('');
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 text-sm">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black uppercase tracking-tight">Users &amp; Access Control</h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Manage team roles, review two-factor authentication and check sign-in history.</p>
        </div>
        <button type="button" onClick={onRefresh} aria-label="Refresh users" className="p-2 hover:text-violet-500"><RefreshCw size={16}/></button>
      </header>
      <div className="grid items-start gap-6 xl:grid-cols-3">
        {isOwner && (
          <section className={card + ' space-y-4 p-5'}>
            <h2 className="flex items-center gap-2 font-bold"><UserPlus size={17} className="text-violet-500"/>Create User</h2>
            <form onSubmit={createUser} className="space-y-4 text-xs">
              <label className="block space-y-1.5">
                <span className="font-semibold">Gmail address (@gmail.com only)</span>
                <input placeholder="editor@gmail.com" type="email" required autoComplete="email"
                  pattern="[^@]+@[Gg][Mm][Aa][Ii][Ll][.][Cc][Oo][Mm]" title="Use an @gmail.com address"
                  className={field} maxLength={80} value={email} onChange={e => setEmail(e.target.value)} />
              </label>
              <p className="text-[var(--text-muted)]">Approve a team member by Gmail address. New users start as Viewers. Change their role in the members list.</p>
              <button disabled={creating} className="w-full rounded-lg bg-violet-600 py-3 font-bold text-white hover:bg-violet-700 disabled:opacity-50">{creating ? 'Creating...' : 'Approve Gmail address'}</button>
            </form>
            {feedback && <p role="status" className="break-words text-xs">{feedback}</p>}
            {invites.length > 0 && <h3 className="font-bold">Pending invitations</h3>}
            {invites.map(inv => <div key={inv.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="break-all">{inv.email} &middot; {ROLE_LABELS[inv.role]}<br/>Expires {formatIstDate(inv.expires_at)}</span>
              <button disabled={!!busyId} className="text-rose-500" onClick={() => runUserAction('invite-'+inv.id, () => onRevokeInvite(inv.id))}>Revoke</button>
            </div>)}
          </section>
        )}
        <div className={'min-w-0 space-y-6 ' + (isOwner ? 'xl:col-span-2' : 'xl:col-span-3')}>
          <section className={card + ' overflow-x-auto'}>
            <table className="w-full whitespace-nowrap text-xs">
              <thead><tr className={head}><th>Member</th><th>Role</th><th>Verification</th><th className="text-right">Actions</th></tr></thead>
              <tbody>{users.map(u => (
                <tr key={u.id} className={row}>
                  <td><strong>{u.full_name || u.username}</strong>{u.pending_approval ? ' (Pending approval)' : !u.is_active && ' (Inactive)'}<div className="text-[var(--text-muted)]">{u.full_name || u.email !== u.username ? u.email || u.username : null}</div></td>
                  <td>{isOwner && !u.is_self && u.is_active ?
                    <select aria-label={'Role for '+u.username} className={field + ' !w-auto !py-1.5'} value={u.role} disabled={!!busyId} onChange={e => runUserAction(u.id, () => onUpdateRole(u.id,e.target.value))}>
                      {ROLES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
                    </select> : ROLE_LABELS[u.role]}</td>
                  <td>
                    {u.email_otp && <span className="flex items-center gap-1 text-violet-500"><KeyRound size={13}/>Email OTP</span>}
                    {u.pending_setup && <span className="flex items-center gap-1 text-emerald-600"><ShieldCheck size={13}/>Setup pending</span>}
                    {!u.email_otp && !u.pending_setup && 'Setup required'}
                  </td>
                  <td className="text-right">{u.is_self ? 'You' : isOwner && (u.pending_approval ?
                    <button type="button" className="rounded-lg bg-violet-600 px-3 py-2 font-semibold text-white" disabled={!!busyId}
                      onClick={() => {
                        if (window.confirm('Approve Viewer access for ' + u.email + '?')) runUserAction(u.id, () => onToggleStatus(u.id, true));
                      }}>Approve</button> :
                    <button disabled={!!busyId} aria-label={(u.is_active ? 'Deactivate ' : 'Activate ')+u.username} title={u.is_active ? 'Deactivate' : 'Activate'} className="p-2" onClick={() => {
                      if (window.confirm((u.is_active ? 'Deactivate ' : 'Activate ')+u.username+'?')) runUserAction(u.id, () => onToggleStatus(u.id,!u.is_active));
                    }}>{u.is_active ? <UserX size={16} className="text-rose-500"/> : <UserCheck size={16} className="text-emerald-500"/>}</button>
                  )}</td>
                </tr>
              ))}</tbody>
            </table>
          </section>
          <section className={card}>
            <h2 className="border-b border-[var(--divider)] px-4 py-3 text-xs font-bold uppercase tracking-wide text-violet-500">Login &amp; Access History</h2>
            <div className="max-h-96 overflow-auto">
              <table className="w-full whitespace-nowrap text-xs">
                <thead><tr className={head}><th>Account</th><th>Role</th><th>Method</th><th>Time (IST)</th></tr></thead>
                <tbody>{history.map(ev => (
                  <tr className={row} key={ev.id}>
                    <td><details><summary className="cursor-pointer">{ev.username || 'Unknown'}</summary><p className="max-w-56 whitespace-normal break-words">{ev.ip} &middot; {ev.user_agent}</p></details></td>
                    <td>{ROLE_LABELS[ev.role] || '-'}</td><td>{METHODS[ev.result] || ev.result}</td><td>{formatIstDate(ev.created_at)}</td>
                  </tr>
                ))}</tbody>
              </table>
              {!history.length && <p className="p-4 text-xs">No login events yet.</p>}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
