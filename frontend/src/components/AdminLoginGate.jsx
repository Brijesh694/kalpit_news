import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Mail, ShieldCheck } from 'lucide-react';
import { acceptAdminInvite, requestAdminCode, loginAdmin, verifyAdminEmail } from '../services/api';

const field = 'mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base font-normal text-slate-950 outline-violet-600';
const link = 'inline-flex items-center justify-center gap-2 text-sm font-semibold text-violet-700 hover:underline disabled:opacity-50';

export default function AdminLoginGate({ onSuccess, onBackToSite, inviteToken, branding }) {
  const [step, setStep] = useState(1);
  const [joining, setJoining] = useState(Boolean(inviteToken));
  const [invite, setInvite] = useState(inviteToken);
  const [identifier, setIdentifier] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [verified, setVerified] = useState(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [alreadySent, setAlreadySent] = useState(false);
  const [resend, setResend] = useState(0);

  useEffect(() => {
    if (!resend) return;
    const timer = setTimeout(() => setResend(resend - 1), 1000);
    return () => clearTimeout(timer);
  }, [resend]);

  function restart() {
    setStep(1);
    setJoining(Boolean(invite));
    setIdentifier('');
    setChallenge('');
    setCode('');
    setVerified(null);
    setFullName('');
    setUsername('');
    setPassword('');
    setVisible(false);
    setError('');
    setResend(0);
  }

  async function submit(event, retry = false) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (step === 1 || retry) {
        const result = invite
          ? await acceptAdminInvite(invite, identifier.trim())
          : await requestAdminCode(identifier.trim(), joining);
        setInvite(null);
        setChallenge(result.challenge_token);
        setCode('');
        setAlreadySent(Boolean(result.already_sent));
        setResend(result.retry_after ?? 60);
        setStep(2);
      } else if (step === 2) {
        const result = await verifyAdminEmail(challenge, code);
        setVerified(result);
        setFullName(result.full_name);
        setJoining(result.new_user);
        setCode('');
        setStep(3);
      } else if (step === 3) {
        const session = await loginAdmin(verified.verification_token, username.trim(), password, fullName.trim());
        setPassword('');
        onSuccess(session);
      }
    } catch (err) {
      setError(err.message || 'Please try again.');
      if (step === 3) setPassword('');
      if (step === 2 && err.retryAfter) setResend(err.retryAfter);
    } finally {
      setBusy(false);
    }
  }

  const headings = ['', invite ? 'Accept invitation' : 'Admin sign in', 'Check your email', joining ? 'Finish account setup' : 'Sign in'];
  const actions = ['', 'Send email code', 'Verify code', joining ? 'Save and sign in' : 'Sign in'];
  return (
    <main data-theme="light" className="grid min-h-dvh place-items-center bg-[#f4f5fa] p-4 text-slate-950 [color-scheme:light]">
      <section className="w-full max-w-md space-y-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-200/60 sm:p-8">
        <img className="mx-auto h-9 max-w-full" src={branding?.logo_light || '/brand/logo-light.svg'} alt={branding?.site_name || 'Kalpit News'} />
        {step > 0 && step < 4 && <div className="flex gap-2" aria-label={'Step ' + step + ' of 3'}>
          {[1,2,3].map(n => <span key={n} className={'h-1 flex-1 rounded ' + (step >= n ? 'bg-violet-600' : 'bg-slate-100')} />)}
        </div>}
        <h1 aria-live="polite" className="text-center text-2xl font-extrabold">{headings[step]}</h1>
          <form key={step} className="space-y-4 text-sm" onSubmit={submit}>
            {step === 1 && <>
              <p className="text-slate-600">{joining ? 'Enter the Gmail address on your invitation.' : 'We will send a code to your saved email. If you share a name, use your username.'}</p>
              <label className="block font-semibold">{joining ? 'Gmail address' : 'Name, username or email'}
                <input autoFocus required className={field} autoComplete={joining ? 'email' : 'username'} type={joining ? 'email' : 'text'} maxLength={100}
                  value={identifier} onChange={e => setIdentifier(e.target.value)} />
              </label>
            </>}
            {step === 2 && <>
              <Mail className="mx-auto text-violet-600"/>
              <p className="text-center text-slate-600">{alreadySent ? 'Use the code we sent less than a minute ago.' : joining ? 'We sent a six-digit code to ' + identifier.trim() + '. Check Spam if you do not see it.' : 'If the account matches, check its inbox for a six-digit code.'} Codes expire after five minutes.</p>
              <label className="block font-semibold">Email code
                <input required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                  className={field + ' text-center font-mono tracking-[.4em]'} value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, ''))}/>
              </label>
              <button className={link} type="button" disabled={busy || resend > 0} onClick={e => submit(e, true)}>{resend ? 'Resend in ' + resend + 's' : 'Resend code'}</button>
            </>}
            {step === 3 && <>
              <p className="flex items-center gap-2 break-all rounded-xl bg-emerald-50 p-3 text-emerald-800"><ShieldCheck className="shrink-0" size={18}/>Verified {verified.email}</p>
              {joining && <label className="block font-semibold">Full name<input required autoFocus autoComplete="name" maxLength={100} className={field} value={fullName} onChange={e => setFullName(e.target.value)}/></label>}
              <label className="block font-semibold">Username
                <input required autoFocus={!joining} autoComplete="username" maxLength={80} minLength={joining ? 3 : 1} className={field} value={username} onChange={e => setUsername(e.target.value)}/>
              </label>
              <label className="block font-semibold">Password
                <span className="relative block">
                  <input required autoComplete={joining ? 'new-password' : 'current-password'} type={visible ? 'text' : 'password'} minLength={joining ? 12 : 1} maxLength={256} className={field + ' pr-12'} value={password} onChange={e => setPassword(e.target.value)}/>
                  <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} className="absolute right-3 top-1/2 -translate-y-1/2" onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
                </span>
                {joining && <span className="mt-1 block text-xs font-normal text-slate-600">Use at least 12 characters.</span>}
              </label>
            </>}
            {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-800">{error}</p>}
            <button disabled={busy} className="w-full rounded-xl bg-violet-600 p-3 font-bold text-white hover:bg-violet-700 disabled:opacity-60">{busy ? 'Please wait...' : actions[step]}</button>
          </form>
        <div className="text-center"><button disabled={busy} type="button" className={link} onClick={step > 1 ? restart : onBackToSite}><ArrowLeft size={15}/>{step > 1 ? 'Start again' : 'Back to site'}</button></div>
      </section>
    </main>
  );
}
