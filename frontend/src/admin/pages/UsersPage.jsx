import React, { useState } from 'react';
import { Check, Copy, KeyRound, MailPlus, RefreshCw, ShieldAlert, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react';
import TotpSetupCard from '../../components/TotpSetupCard';
import { formatIstDate } from '../../utils/formatters';

const ROLES = [
  { id: 'OWNER', label: 'Owner', desc: 'Full access' },
  { id: 'EDITOR', label: 'Editor', desc: 'Editorial & publishing' },
  { id: 'VIEWER', label: 'Viewer', desc: 'Read-only access' },
];
const ROLE_LABELS = { OWNER: 'Owner', EDITOR: 'Editor', VIEWER: 'Viewer' };
const RESULT_LABELS = {
  success: { text: 'Signed in', cls: 'bg-emerald-500/15 text-emerald-700 admin-dark:text-emerald-300' },
  password_rejected: { text: 'Wrong password', cls: 'bg-[#7A1F2B]/15 text-[#7A1F2B] admin-dark:text-rose-300' },
  totp_setup_required: { text: '2FA setup prompted', cls: 'bg-amber-500/15 text-amber-800 admin-dark:text-amber-300' },
  totp_required: { text: '2FA challenge', cls: 'bg-sky-500/15 text-sky-700 admin-dark:text-sky-300' },
  totp_rejected: { text: 'Wrong 2FA code', cls: 'bg-[#7A1F2B]/15 text-[#7A1F2B] admin-dark:text-rose-300' },
  totp_locked: { text: '2FA locked (5m)', cls: 'bg-[#7A1F2B]/15 text-[#7A1F2B] admin-dark:text-rose-300' },
};

const fieldClass = 'rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-3 py-2 text-sm';
const btnClass = 'inline-flex items-center gap-1.5 rounded-lg border border-[var(--divider)] px-3 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer hover:border-[#C9A227]';
const primaryBtn = 'inline-flex items-center gap-1.5 rounded-lg bg-[#14213D] px-4 py-2 text-xs font-semibold text-[#C9A227] disabled:opacity-50 cursor-pointer';

export default function UsersPage({
  data,
  currentRole = 'VIEWER',
  onInvite,
  onRevokeInvite,
  onUpdateRole,
  onToggleStatus,
  onSetupTotp,
  onEnableTotp,
  onResetTotp,
  onRefresh,
}) {
  const users = Array.isArray(data) ? data : (data?.users ?? []);
  const invites = Array.isArray(data?.invites) ? data.invites : [];
  const history = Array.isArray(data?.history) ? data.history : [];
  const isOwner = ['OWNER', 'SUPER_ADMIN'].includes(String(currentRole || '').toUpperCase());
  const selfUser = users.find((u) => u.is_self) || null;

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('EDITOR');
  const [inviting, setInviting] = useState(false);
  const [inviteLink, setInviteLink] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);

  const [totpSetup, setTotpSetup] = useState(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [feedback, setFeedback] = useState('');

  const handleInvite = async (event) => {
    event.preventDefault();
    if (!inviteEmail.trim() || inviting) return;
    setInviting(true);
    setFeedback('');
    setInviteLink('');
    try {
      const res = await onInvite?.(inviteEmail.trim(), inviteRole);
      if (res?.token) {
        setInviteLink(`${window.location.origin}/admin#invite=${encodeURIComponent(res.token)}`);
        setInviteEmail('');
        setFeedback(`Invitation created for ${res.invite?.email || inviteEmail}. Share the one-time link below.`);
      }
    } finally {
      setInviting(false);
    }
  };

  const copyInviteLink = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {}
  };

  const startTotpSetup = async () => {
    setTotpBusy(true);
    setFeedback('');
    try {
      const setup = await onSetupTotp?.();
      if (setup) {
        setTotpSetup(setup);
        setTotpCode('');
      }
    } finally {
      setTotpBusy(false);
    }
  };

  const confirmTotpEnable = async (event) => {
    event.preventDefault();
    if (!totpCode.trim() || totpBusy) return;
    setTotpBusy(true);
    setFeedback('');
    try {
      const ok = await onEnableTotp?.(totpCode.trim());
      if (ok) {
        setTotpSetup(null);
        setTotpCode('');
        setFeedback('Two-factor authentication (TOTP) is now enabled for your account.');
      }
    } finally {
      setTotpBusy(false);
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#C9A227] pb-2">
        <div>
          <span className="vd-label-sc block">Access Control &amp; Security</span>
          <h1 className="font-editorial text-2xl font-bold">Users, Roles &amp; 2FA</h1>
        </div>
        <button type="button" onClick={onRefresh} className={btnClass}>
          <RefreshCw className="h-3.5 w-3.5 text-[#C9A227]" /> Refresh
        </button>
      </div>

      {feedback && (
        <div role="status" className="rounded-lg border border-[#C9A227] bg-[#C9A227]/12 px-4 py-2.5 text-xs font-semibold">
          {feedback}
        </div>
      )}

      {/* My 2FA Security Card */}
      <section className="vd-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-editorial text-lg font-bold flex items-center gap-2">
              {selfUser?.totp_enabled ? <ShieldCheck className="h-5 w-5 text-emerald-600" /> : <ShieldAlert className="h-5 w-5 text-[#C9A227]" />}
              <span>Two-Factor Authentication (TOTP)</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Optional authenticator app (TOTP) protection for your admin account.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {selfUser && (
              <span className={`rounded px-2.5 py-1 text-xs font-semibold ${
                selfUser.totp_enabled
                  ? 'bg-emerald-500/15 text-emerald-700 admin-dark:text-emerald-300'
                  : 'bg-black/10 text-[var(--text-muted)]'
              }`}>
                {selfUser.totp_enabled ? 'Enabled' : 'Off'}
              </span>
            )}
            <button type="button" disabled={totpBusy} onClick={startTotpSetup} className={primaryBtn}>
              <KeyRound className="h-3.5 w-3.5" />
              {selfUser?.totp_enabled ? 'Rotate 2FA Key' : 'Set up 2FA'}
            </button>
          </div>
        </div>

        {totpSetup && (
          <form onSubmit={confirmTotpEnable} className="grid gap-4 border-t border-[var(--divider)] pt-4 md:grid-cols-2 items-center">
            <TotpSetupCard secret={totpSetup.secret} otpauthUri={totpSetup.otpauth_uri} />
            <div className="space-y-3">
              <label className="block text-sm font-semibold">
                Enter 6-digit code from authenticator
                <input
                  required
                  inputMode="numeric"
                  pattern="[0-9\s-]{6,12}"
                  maxLength={12}
                  placeholder="000000"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  className={fieldClass + ' mt-1 block w-full text-center font-mono text-lg tracking-[0.25em]'}
                />
              </label>
              <div className="flex gap-2">
                <button type="submit" disabled={totpBusy} className={primaryBtn}>
                  {totpBusy ? 'Verifying…' : 'Confirm & Enable 2FA'}
                </button>
                <button type="button" disabled={totpBusy} onClick={() => { setTotpSetup(null); setTotpCode(''); }} className={btnClass}>
                  Cancel
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Owner-only User Invitation & Pending Invites */}
      {isOwner && (
        <section className="vd-card p-5 space-y-4">
          <div>
            <h2 className="font-editorial text-lg font-bold flex items-center gap-2">
              <MailPlus className="h-4 w-4 text-[#C9A227]" />
              <span>Invite Admin User</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Invitations expire in 48 hours.
            </p>
          </div>

          <form onSubmit={handleInvite} className="grid gap-3 sm:grid-cols-[1fr_240px_auto] items-end">
            <label className="block text-xs font-semibold">
              Email address
              <input
                type="email"
                required
                maxLength={320}
                placeholder="colleague@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className={fieldClass + ' mt-1 block w-full'}
              />
            </label>
            <label className="block text-xs font-semibold">
              Role
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className={fieldClass + ' mt-1 block w-full'}
              >
                {ROLES.map((r) => (
                  <option key={r.id} value={r.id}>{r.label} — {r.desc}</option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={inviting} className={primaryBtn + ' h-[38px]'}>
              {inviting ? 'Creating…' : 'Create Invite Link'}
            </button>
          </form>

          {inviteLink && (
            <div className="rounded-lg border border-[#C9A227]/60 bg-[#C9A227]/10 p-3 space-y-2 text-xs">
              <p className="font-semibold">One-time invitation link (valid 48 hours):</p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-[200px] break-all rounded bg-black/10 px-2.5 py-1.5 font-mono text-[11px] select-all">
                  {inviteLink}
                </code>
                <button type="button" onClick={copyInviteLink} className={btnClass}>
                  {copiedInvite ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedInvite ? 'Copied' : 'Copy Link'}
                </button>
              </div>
            </div>
          )}

          {invites.length > 0 && (
            <div className="overflow-x-auto border-t border-[var(--divider)] pt-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                Pending Invitations ({invites.length})
              </h3>
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-[var(--divider)] text-xs text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Expires (IST)</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--divider)]">
                  {invites.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-2.5 pr-3 font-medium">{inv.email}</td>
                      <td className="py-2.5 pr-3">{ROLE_LABELS[inv.role] || inv.role}</td>
                      <td className="py-2.5 pr-3 text-xs text-[var(--text-muted)] tabular-nums">{formatIstDate(inv.expires_at)}</td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          disabled={busyId === `revoke-${inv.id}`}
                          onClick={() => runUserAction(`revoke-${inv.id}`, () => onRevokeInvite?.(inv.id))}
                          className={btnClass + ' text-[#7A1F2B] admin-dark:text-rose-300'}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Admin Users & Roles Table */}
      <section className="vd-card overflow-x-auto">
        <div className="px-4 py-3 border-b border-[var(--divider)] flex items-center justify-between">
          <h2 className="font-editorial text-lg font-bold">Team Accounts ({users.length})</h2>
          <span className="text-xs text-[var(--text-muted)]">Owner · Editor · Viewer</span>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--divider)] bg-[var(--vd-surface-alt)] text-xs text-[var(--text-muted)]">
            <tr>
              <th scope="col" className="p-3">Username</th>
              <th scope="col" className="p-3">Email</th>
              <th scope="col" className="p-3">Role</th>
              <th scope="col" className="p-3">2FA (TOTP)</th>
              <th scope="col" className="p-3">Status</th>
              {isOwner && <th scope="col" className="p-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--divider)]">
            {users.map((user) => (
              <tr key={user.id}>
                <th scope="row" className="p-3 font-semibold">
                  {user.username}
                  {user.is_self && <span className="ml-2 rounded bg-[#C9A227]/20 px-1.5 py-0.5 text-[10px] font-bold">You</span>}
                </th>
                <td className="p-3 text-xs text-[var(--text-muted)]">{user.email || '—'}</td>
                <td className="p-3">
                  {isOwner && !user.is_self && user.is_active ? (
                    <select
                      aria-label={`Role for ${user.username}`}
                      value={user.role}
                      disabled={busyId === `role-${user.id}`}
                      onChange={(e) => runUserAction(`role-${user.id}`, () => onUpdateRole?.(user.id, e.target.value))}
                      className={fieldClass + ' py-1 text-xs'}
                    >
                      {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                    </select>
                  ) : (
                    <span className="rounded bg-[#14213D] px-2 py-0.5 text-xs font-semibold text-[#C9A227]">
                      {ROLE_LABELS[user.role] || user.role}
                    </span>
                  )}
                </td>
                <td className="p-3 text-xs">
                  <span className={`rounded px-2 py-0.5 font-semibold ${
                    user.totp_enabled
                      ? 'bg-emerald-500/15 text-emerald-700 admin-dark:text-emerald-300'
                      : 'bg-black/10 text-[var(--text-muted)]'
                  }`}>
                    {user.totp_enabled ? 'Enabled' : 'Off'}
                  </span>
                </td>
                <td className="p-3 text-xs">
                  <span className={`font-semibold ${user.is_active ? 'text-emerald-700 admin-dark:text-emerald-300' : 'text-[#7A1F2B] admin-dark:text-rose-300'}`}>
                    {user.is_active ? 'Active' : 'Inactive'}
                  </span>
                </td>
                {isOwner && (
                  <td className="p-3 text-right">
                    {!user.is_self && (
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {user.totp_enabled && (
                          <button
                            type="button"
                            disabled={busyId === `totp-${user.id}`}
                            onClick={() => {
                              if (window.confirm(`Reset 2FA for ${user.username}? They will be required to set it up again on next login.`)) {
                                runUserAction(`totp-${user.id}`, () => onResetTotp?.(user.id));
                              }
                            }}
                            className={btnClass}
                          >
                            <KeyRound className="h-3.5 w-3.5" /> Reset 2FA
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === `status-${user.id}`}
                          onClick={() => runUserAction(`status-${user.id}`, () => onToggleStatus?.(user.id, !user.is_active))}
                          className={btnClass}
                        >
                          {user.is_active ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                          {user.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {users.length === 0 && (
              <tr><td colSpan={isOwner ? 6 : 5} className="p-4 text-[var(--text-muted)]">No users found.</td></tr>
            )}
          </tbody>
        </table>
      </section>

      {/* Login History Table */}
      <section className="vd-card overflow-x-auto">
        <div className="px-4 py-3 border-b border-[var(--divider)] flex items-center justify-between">
          <h2 className="font-editorial text-lg font-bold">Login History</h2>
          <span className="text-xs text-[var(--text-muted)]">
            {isOwner ? 'All admin accounts (latest 100)' : 'Your login activity (latest 100)'}
          </span>
        </div>
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="border-b border-[var(--divider)] bg-[var(--vd-surface-alt)] text-xs text-[var(--text-muted)]">
            <tr>
              <th scope="col" className="p-3">Time (IST)</th>
              <th scope="col" className="p-3">Username</th>
              <th scope="col" className="p-3">Result</th>
              <th scope="col" className="p-3">IP Address</th>
              <th scope="col" className="p-3">User Agent</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--divider)]">
            {history.map((ev) => {
              const badge = RESULT_LABELS[ev.result] || { text: ev.result, cls: 'bg-black/10 text-[var(--text-muted)]' };
              return (
                <tr key={ev.id}>
                  <td className="p-3 whitespace-nowrap text-xs text-[var(--text-muted)] tabular-nums">{formatIstDate(ev.created_at)}</td>
                  <td className="p-3 font-semibold">{ev.username || 'Unknown'}</td>
                  <td className="p-3">
                    <span className={`rounded px-2 py-0.5 text-xs font-semibold ${badge.cls}`}>{badge.text}</span>
                  </td>
                  <td className="p-3 font-mono text-xs">{ev.ip}</td>
                  <td className="p-3 max-w-xs truncate text-xs text-[var(--text-muted)]" title={ev.user_agent}>{ev.user_agent || '—'}</td>
                </tr>
              );
            })}
            {history.length === 0 && (
              <tr><td colSpan={5} className="p-4 text-[var(--text-muted)]">No login events recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
