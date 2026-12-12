import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { acceptAdminInvite, getAuthLockoutStatus, loginAdmin, verifyAdminTotp } from '../services/api';
import '../admin/admin.css';

const inputClass = 'mt-1 block w-full rounded-lg border border-[#14213D]/20 bg-[#FBF8F1] px-3 py-2.5 text-sm focus:border-[#C9A227] focus:outline-none';

export default function AdminLoginGate({ onSuccess, onBackToSite, inviteToken, branding }) {
  const [joining] = useState(Boolean(inviteToken));
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [challenge, setChallenge] = useState(null);
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lockout, setLockout] = useState(0);
  const locked = lockout > 0;
  const site = branding?.site_name || 'Kalpit News';

  useEffect(() => {
    let active = true;
    if (!inviteToken) getAuthLockoutStatus().then((result) => {
      if (active && result.locked) setLockout(result.retry_after);
    }).catch(() => {});
    return () => { active = false; };
  }, [inviteToken]);

  useEffect(() => {
    if (!locked) return;
    const timer = setInterval(() => setLockout((current) => Math.max(0, current - 1)), 1000);
    return () => clearInterval(timer);
  }, [locked]);

  const submitCredentials = async (event) => {
    event.preventDefault();
    if (submitting || locked) return;
    setSubmitting(true);
    setError('');
    try {
      const result = joining
        ? await acceptAdminInvite(inviteToken, username.trim(), password)
        : await loginAdmin(username.trim(), password);
      setPassword('');
      if (result.requires_totp) {
        setChallenge(result);
        setTotpCode('');
      } else if (result.access_token) {
        onSuccess(result);
      }
    } catch (failure) {
      if (failure.status === 429 && failure.retryAfter) setLockout(failure.retryAfter);
      setError(failure.message || 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitTotp = async (event) => {
    event.preventDefault();
    if (submitting || !challenge?.challenge_token) return;
    setSubmitting(true);
    setError('');
    try {
      const result = await verifyAdminTotp(challenge.challenge_token, totpCode.trim());
      if (result.access_token) onSuccess(result);
    } catch (failure) {
      if (failure.status === 429 && failure.retryAfter) setLockout(failure.retryAfter);
      setError(failure.message || 'Invalid 2FA code.');
    } finally {
      setSubmitting(false);
    }
  };

  const heading = challenge
    ? '2-Factor Verification'
    : (joining ? 'Accept admin invitation' : site + ' Admin');

  return (
    <div data-theme="light" className="kn-admin flex min-h-screen items-center justify-center bg-[var(--bg-base)] p-4 text-[var(--text-primary)] [color-scheme:light]">
      <div className="vd-card w-full max-w-md space-y-5 p-6 sm:p-8">
        <header className="space-y-3 border-b-2 border-[#C9A227] pb-4 text-center">
          <img src={branding?.logo_light || '/brand/logo-light.svg'} alt={site} className="mx-auto h-9 w-auto object-contain" />
          <h1 className="font-editorial text-2xl font-bold">{heading}</h1>
        </header>

        {locked && <p role="alert" className="rounded-lg bg-[#7A1F2B]/10 p-3 text-sm text-[#7A1F2B]">Too many attempts. Try again in {lockout} seconds.</p>}
        {error && !locked && <p role="alert" className="rounded-lg bg-[#7A1F2B]/10 p-3 text-sm text-[#7A1F2B]">{error}</p>}

        {challenge ? (
          <form onSubmit={submitTotp} className="space-y-4 text-sm">
            <p className="text-center text-xs text-[#5B6475]">
              Signed in as <strong>{challenge.username}</strong> ({challenge.role}). Enter the 6-digit code from your authenticator app.
            </p>

            <label className="block font-semibold">
              6-digit authenticator code
              <input
                required
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9\s-]{6,12}"
                maxLength={12}
                placeholder="000000"
                value={totpCode}
                onChange={(event) => setTotpCode(event.target.value)}
                disabled={submitting || locked}
                className={inputClass + ' text-center font-mono text-lg tracking-[0.25em]'}
              />
            </label>

            <button type="submit" disabled={submitting || locked} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#14213D] px-4 py-3 font-semibold text-white disabled:opacity-50 cursor-pointer">
              <ShieldCheck size={17} />
              {submitting ? 'Verifying…' : 'Verify & Sign in'}
            </button>

            <button
              type="button"
              onClick={() => { setChallenge(null); setTotpCode(''); setError(''); }}
              className="mx-auto block text-xs font-semibold text-[#5B6475] hover:underline cursor-pointer"
            >
              Use a different account
            </button>
          </form>
        ) : (
          <form onSubmit={submitCredentials} className="space-y-4 text-sm">
            <label className="block font-semibold">Username
              <input required autoComplete="username" value={username} minLength={joining ? 3 : undefined} maxLength={80}
                onChange={(event) => setUsername(event.target.value)} disabled={locked || submitting} className={inputClass} />
            </label>
            <label className="block font-semibold">Password
              <span className="relative block">
                <input required type={showPassword ? 'text' : 'password'} autoComplete={joining ? 'new-password' : 'current-password'}
                  minLength={joining ? 12 : undefined} maxLength={256} value={password}
                  onChange={(event) => setPassword(event.target.value)} disabled={locked || submitting} className={inputClass + ' pr-10'} />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2">{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button>
              </span>
              {joining && <span className="mt-1 block text-xs font-normal text-[#5B6475]">Use at least 12 characters.</span>}
            </label>

            <button type="submit" disabled={submitting || locked} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#14213D] px-4 py-3 font-semibold text-white disabled:opacity-50 cursor-pointer">
              <Lock size={17} />
              {submitting ? 'Verifying…' : joining ? 'Create account' : 'Sign in'}
            </button>
          </form>
        )}

        <button type="button" onClick={onBackToSite} className="mx-auto flex items-center gap-1 text-xs text-[#5B6475] cursor-pointer">
          <ArrowLeft size={14} /> Back to public site
        </button>
      </div>
    </div>
  );
}
