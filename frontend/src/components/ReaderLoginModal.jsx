import React, { useEffect, useRef, useState } from 'react';
import { Mail, X, ShieldCheck } from 'lucide-react';

import {
  getGoogleConfig,
  loginWithGoogle,
  sendReaderCode,
  verifyReaderCode
} from '../services/api';

let googleScriptPromise;

function loadGoogleScript() {
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }

  if (!googleScriptPromise) {
    googleScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');

      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;

      script.onload = resolve;

      script.onerror = () => {
        script.remove();
        googleScriptPromise = null;
        reject(new Error('Unable to load Google Sign-In.'));
      };

      document.head.appendChild(script);
    });
  }

  return googleScriptPromise;
}

export default function ReaderLoginModal({
  open,
  onClose,
  onSuccess
}) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState('email');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const [googleLoading, setGoogleLoading] = useState(true);
  const [googleError, setGoogleError] = useState('');

  const googleRef = useRef(null);
  const callbacksRef = useRef({ onClose, onSuccess });

  useEffect(() => {
    callbacksRef.current = { onClose, onSuccess };
  }, [onClose, onSuccess]);

  const isDark =
    document.documentElement.getAttribute('data-theme') === 'dark';

  useEffect(() => {
    if (!open) return;

    let active = true;

    setGoogleLoading(true);
    setGoogleError('');
    setStatus('');

    async function initializeGoogle() {
      try {
        const config = await getGoogleConfig();

        if (!config?.client_id) {
          throw new Error(
            'Google Sign-In is not configured. Please check GOOGLE_CLIENT_ID.'
          );
        }

        await loadGoogleScript();

        if (!active || !googleRef.current) return;

        window.google.accounts.id.initialize({
          client_id: config.client_id,
          auto_select: false,
          ux_mode: 'popup',

          callback: async (response) => {
            if (!active) return;

            setBusy(true);
            setStatus('');

            try {
              if (!response.credential) {
                throw new Error('Google authentication failed.');
              }

              const data = await loginWithGoogle(
                response.credential
              );

              if (!data?.user) {
                throw new Error('Google login failed.');
              }

              if (active) {
                callbacksRef.current.onSuccess?.(data.user);
                callbacksRef.current.onClose?.();
              }

            } catch (error) {
              if (active) {
                setGoogleError(
                  error.message || 'Google Sign-In failed.'
                );
              }
            } finally {
              if (active) setBusy(false);
            }
          }
        });

        googleRef.current.innerHTML = '';

        window.google.accounts.id.renderButton(
          googleRef.current,
          {
            type: 'standard',
            theme: isDark ? 'filled_black' : 'outline',
            size: 'large',
            text: 'signin_with',
            shape: 'rectangular',
            logo_alignment: 'left',
            width: Math.min(
              320,
              googleRef.current.clientWidth || 280
            )
          }
        );

      } catch (error) {
        if (active) {
          setGoogleError(error.message);
        }
      } finally {
        if (active) {
          setGoogleLoading(false);
        }
      }
    }

    initializeGoogle();

    return () => {
      active = false;
    };

  }, [open, isDark]);

  const handleSend = async (event) => {
    event.preventDefault();

    setBusy(true);
    setStatus('');

    try {
      await sendReaderCode(email);

      setStep('code');
      setStatus('Verification code requested.');

    } catch (error) {
      setStatus(
        error.message || 'Could not send verification code.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (event) => {
    event.preventDefault();

    setBusy(true);
    setStatus('');

    try {
      const data = await verifyReaderCode(email, code);

      onSuccess?.(data.user);
      onClose?.();

    } catch (error) {
      setStatus(
        error.message || 'Invalid verification code.'
      );
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sign in to Kalpit News"
        className="w-full max-w-md rounded-2xl border border-[var(--kn-divider)] bg-[var(--kn-bg)] text-[var(--kn-ink)] p-7 shadow-2xl relative"
        onClick={(event) => event.stopPropagation()}
      >

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close login"
          className="absolute top-4 right-4 p-2 rounded-lg text-[var(--kn-muted)] hover:bg-[var(--kn-surface)] cursor-pointer"
        >
          <X size={20} />
        </button>

        {/* Logo */}
        <div className="flex justify-center mb-5">
          <img
            src={
              isDark
                ? '/brand/logo-dark-transparent.svg'
                : '/brand/logo-light.svg'
            }
            alt="Kalpit News"
            className="h-10 w-auto object-contain"
          />
        </div>

        {/* Heading */}
        <div className="text-center mb-6">
          <h2 className="text-2xl font-bold">
            Welcome to Kalpit News
          </h2>

          <p className="text-sm text-[var(--kn-muted)] mt-2">
            Sign in to save your favourite articles.
          </p>
        </div>

        {/* Google Sign-In */}
        {googleLoading && (
          <p className="text-center text-sm text-[var(--kn-muted)] mb-3">
            Loading Google Sign-In...
          </p>
        )}

        <div
          ref={googleRef}
          className="w-full flex justify-center min-h-10"
          style={{
            pointerEvents: busy ? 'none' : 'auto',
            opacity: busy ? 0.5 : 1
          }}
        />

        {googleError && (
          <p
            role="alert"
            className="mt-3 text-xs text-red-500 text-center"
          >
            {googleError}
          </p>
        )}

        {/* Divider */}
        <div className="flex items-center gap-3 my-6">
          <div className="flex-1 h-px bg-[var(--kn-divider)]" />

          <span className="text-xs text-[var(--kn-muted)]">
            OR
          </span>

          <div className="flex-1 h-px bg-[var(--kn-divider)]" />
        </div>

        {/* Email Login */}
        <form
          onSubmit={
            step === 'email'
              ? handleSend
              : handleVerify
          }
          className="space-y-3"
        >
          <input
            type="email"
            required
            value={email}
            disabled={step === 'code' || busy}
            onChange={(event) =>
              setEmail(event.target.value)
            }
            placeholder="Enter your email address"
            className="w-full h-12 px-4 rounded-lg border border-[var(--kn-divider)] bg-[var(--kn-surface)] text-[var(--kn-ink)] text-sm outline-none focus:border-[#0C399C]"
          />

          {step === 'code' && (
            <>
              <input
                type="text"
                required
                maxLength={6}
                pattern="[0-9]{6}"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) =>
                  setCode(
                    event.target.value.replace(/\D/g, '')
                  )
                }
                placeholder="Enter 6-digit code"
                className="w-full h-12 px-4 rounded-lg border border-[var(--kn-divider)] bg-[var(--kn-surface)] text-[var(--kn-ink)] text-sm outline-none"
              />

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setStep('email');
                  setCode('');
                  setStatus('');
                }}
                className="text-xs text-[var(--kn-blue)] cursor-pointer"
              >
                Change email address
              </button>
            </>
          )}

          {status && (
            <p
              role="status"
              className="text-xs text-[var(--kn-muted)]"
            >
              {status}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-12 rounded-lg bg-[#0C399C] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
          >
            <Mail size={18} />

            {busy
              ? 'Please wait...'
              : step === 'email'
                ? 'Continue with Email'
                : 'Verify Code'}
          </button>
        </form>

        {/* Security Information */}
        <div className="flex items-center justify-center gap-2 mt-6 text-xs text-[var(--kn-muted)]">
          <ShieldCheck size={16} />
          Secure Google authentication
        </div>

      </div>
    </div>
  );
}