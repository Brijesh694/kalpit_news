import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  X
} from 'lucide-react';

import { sendFooterContactMail, submitArticleSourceRequest } from '../services/api';

const SOCIAL_ITEMS = [
  {
    key: 'facebook',
    label: 'Facebook',
    fallbackUrl: 'https://www.facebook.com/',
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4" aria-hidden="true">
        <path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1v2.1H7.7v3h2.5V21h3.3z" />
      </svg>
    ),
  },
  {
    key: 'instagram',
    label: 'Instagram',
    fallbackUrl: 'https://www.instagram.com/',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    key: 'x',
    label: 'X',
    fallbackUrl: 'https://x.com/',
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4" aria-hidden="true">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    ),
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    fallbackUrl: 'https://www.linkedin.com/',
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4" aria-hidden="true">
        <path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.16 8.22C14.37 8.22 13.48 9.2 13.02 9.93V8.5H9.65C9.7 9.48 9.65 19.5 9.65 19.5H13.02V13.36C13.02 13.02 13.05 12.69 13.15 12.45C13.42 11.78 14.03 11.09 15.07 11.09C16.41 11.09 17.06 12.11 17.06 13.6V19.5H20.44V13.02Z" />
      </svg>
    ),
  },
  {
    key: 'youtube',
    label: 'YouTube',
    fallbackUrl: 'https://www.youtube.com/',
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4" aria-hidden="true">
        <path d="M21.58 7.19a2.5 2.5 0 0 0-1.76-1.77C18.25 5 12 5 12 5s-6.25 0-7.82.42A2.5 2.5 0 0 0 2.42 7.19C2 8.77 2 12 2 12s0 3.23.42 4.81a2.5 2.5 0 0 0 1.76 1.77C5.75 19 12 19 12 19s6.25 0 7.82-.42a2.5 2.5 0 0 0 1.76-1.77C22 15.23 22 12 22 12s0-3.23-.42-4.81ZM10 15V9l5.2 3L10 15Z" />
      </svg>
    ),
  },
];

const TOPICS = [
  'India',
  'Gujarat',
  'World',
  'Business',
  'Tech',
  'Sports',
  'Entertainment',
  'Science'
];

export default function Footer({
  branding,
  onCookieSettings,
  categories = TOPICS,
  onSelectCategory,
  onOpenAll,
  onGoHome
}) {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [modal, setModal] = useState(null);
  const [articleCode, setArticleCode] = useState('');
  const [sourceEmail, setSourceEmail] = useState('');
  const [sourceStatus, setSourceStatus] = useState('');
  const [sourceSending, setSourceSending] = useState(false);

  const submitSource = async (event) => {
    event.preventDefault();
    if (sourceSending) return;
    setSourceSending(true);
    setSourceStatus('');
    try {
      await submitArticleSourceRequest(articleCode.trim(), sourceEmail.trim());
      setSourceStatus('Your request was sent to the Kalpit News Desk.');
      setArticleCode('');
      setSourceEmail('');
    } catch (error) {
      setSourceStatus(error.message || 'Could not submit the source request.');
    } finally {
      setSourceSending(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!email.trim() || sending) return;

    setSending(true);
    setStatusMsg('');

    try {
      await sendFooterContactMail(
        email.trim(),
        message.trim()
      );

      setStatusMsg('Message sent to Kalpit News Desk.');
      setEmail('');
      setMessage('');

    } catch (err) {
      setStatusMsg(
        err.message || 'Could not send right now.'
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <footer className="px-3 sm:px-6 lg:px-8 pb-8 pt-6 mt-12">

      <div className="max-w-7xl mx-auto overflow-hidden rounded-[28px] bg-[#111827] text-white p-6 sm:p-8 lg:p-10 border border-white/10 shadow-xl">

        <div className="grid grid-cols-1 min-w-0 md:grid-cols-2 lg:grid-cols-[1.05fr_1.35fr_0.75fr_1fr] gap-8 items-start">

          {/* 1. Brand Column */}
          <div className="space-y-4 min-w-0 text-center md:text-left">

            <button
              type="button"
              onClick={onGoHome}
              className="w-full text-center md:text-left rounded-[12px] bg-white/5 border border-white/10 p-4 hover:border-[#880FAA] transition-colors cursor-pointer flex flex-col items-center md:items-start"
            >
              <img
                src={branding?.logo_dark || '/brand/logo-dark-transparent.svg'}
                alt={branding?.site_name || 'Kalpit News'}
                className="h-9 w-auto object-contain"
              />
            </button>

            <p className="text-xs text-white/70 leading-relaxed">
              Factual news, regional dispatches from
              Gujarat &amp; India, and concise explainers
              compiled by Kalpit News Desk.
            </p>

            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 pt-1">
              {SOCIAL_ITEMS.map(({ key, label, fallbackUrl, icon }) => {
                const configuredUrl = branding?.social_links?.[key]?.trim();
                const href = configuredUrl || fallbackUrl;
                return (
                  <a
                    key={key}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={label}
                    title={label}
                    className={`w-9 h-9 rounded-full border transition-colors flex items-center justify-center ${
                      configuredUrl
                        ? 'bg-white/10 border-white/25 text-white hover:border-[#93C5FD] hover:bg-white/15'
                        : 'bg-white/5 border-white/10 text-white/60 hover:text-white hover:border-[#93C5FD] hover:bg-white/10'
                    }`}
                  >
                    {icon}
                  </a>
                );
              })}
            </div>

          </div>

          {/* 2. Explore Topics */}
          <div className="space-y-4">

            <h3 className="text-center kn-headline text-base tracking-tight">
              Explore Topics
            </h3>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 max-w-xs mx-auto">

              {categories.map((cat, idx) => {
                const isOddLast = categories.length % 2 === 1 && idx === categories.length - 1;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => onSelectCategory?.(cat)}
                    className={`group cursor-pointer text-center text-sm font-medium text-white/75 hover:text-white transition-all inline-flex items-center justify-center gap-1.5 py-1 ${
                      isOddLast ? 'col-span-2' : ''
                    }`}
                  >
                    <span>{cat}</span>

                    <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-[#93C5FD]" />
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onOpenAll}
                className="col-span-2 mt-2 pt-2 border-t border-white/10 text-center text-sm font-bold text-[#93C5FD] hover:underline inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <span>All news</span>

                <ArrowUpRight className="w-4 h-4" />
              </button>

            </div>
          </div>

          {/* 3. Quick Links */}
          <div className="space-y-4 min-w-0 text-center md:text-left">

            <h3 className="kn-headline text-base tracking-tight">
              Quick Links
            </h3>

            <div className="flex flex-col items-center md:items-start gap-2 text-sm text-white/75">

              <button
                type="button"
                onClick={onGoHome}
                className="text-center md:text-left hover:text-white cursor-pointer"
              >
                Home
              </button>

              <button
                type="button"
                onClick={() => setModal('about')}
                className="text-center md:text-left hover:text-white cursor-pointer"
              >
                About Us
              </button>

              <button
                type="button"
                onClick={() => setModal('source')}
                className="text-center md:text-left hover:text-white cursor-pointer"
              >
                Request a Source
              </button>

              <button
                type="button"
                onClick={() => setModal('privacy')}
                className="text-center md:text-left hover:text-white cursor-pointer"
              >
                Privacy Policy
              </button>
              {onCookieSettings && <button type="button" onClick={onCookieSettings} className="hover:text-white">Cookie settings</button>}
              {branding?.grievance_email && <a href={`mailto:${branding.grievance_email}`} className="hover:text-white">
                Grievance officer{branding.grievance_name ? ` · ${branding.grievance_name}` : ''}
              </a>}

            </div>
          </div>

          {/* 4. Reach Us */}
          <div className="space-y-3 min-w-0 text-center md:text-left">

            <h3 className="kn-headline text-base tracking-tight">
              Reach Us
            </h3>

            <form
              onSubmit={handleSubmit}
              className="w-full min-w-0 rounded-[12px] bg-white/5 border border-white/10 p-4 space-y-2.5"
            >

              <p className="text-[10px] font-bold uppercase tracking-wider text-[#93C5FD]">
                SEND US A MAIL
              </p>

              {/* Email Field First */}
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Your email"
                aria-label="Your email"
                className="w-full h-9 px-3 rounded-[6px] bg-white/10 border border-white/15 text-xs text-white placeholder-white/50 outline-none focus:border-[#93C5FD]"
              />

              {/* Message Field and Send Button */}
              <div className="flex items-center gap-2">

                <input
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tip, correction, or article code..."
                  aria-label="Tip, correction, or article code"
                  className="min-w-0 flex-1 h-9 px-3 rounded-full bg-white/10 border border-white/15 text-xs text-white placeholder-white/50 outline-none focus:border-[#93C5FD]"
                />

                <button
                  type="submit"
                  disabled={sending}
                  aria-label="Send mail"
                  title="Send mail"
                  className="w-9 h-9 rounded-full bg-[#0C399C] hover:bg-[#530080] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {sending ? (
                    <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  ) : (
                    <ArrowRight className="w-4 h-4" />
                  )}
                </button>

              </div>

              {statusMsg && (
                <p
                  role="status"
                  className="text-[11px] text-[#93C5FD]"
                >
                  {statusMsg}
                </p>
              )}

            </form>
          </div>

        </div>

        {/* 5. Copyright Section */}
        <div className="mt-8 pt-5 border-t border-white/10 flex items-center justify-center text-xs text-white/60">

          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center">

            <span>
              © 2026 News. All rights reserved
            </span>

            <span className="hidden sm:inline text-white/30">
              |
            </span>

            <span>
              Developed by{' '}

              <a
                href="https://kalpitevolution.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-white font-bold hover:text-[#93C5FD] transition-colors"
              >
                Kalpit Evolution
              </a>

            </span>

          </div>

        </div>

      </div>

      {/* Information Modal */}
      {modal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setModal(null)}
        >

          <div
            role="dialog"
            aria-modal="true"
            aria-label="Kalpit News information"
            className="w-full max-w-md kn-card p-6 space-y-3 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >

            <div className="flex items-center justify-between">

              <h4 className="kn-headline text-lg capitalize">
                {modal === 'source'
                  ? 'Request a Source'
                  : modal === 'about'
                    ? 'About Kalpit News'
                    : 'Privacy & DPDP Notice'}
              </h4>

              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Close modal"
                className="p-1 rounded hover:bg-[var(--kn-surface)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

            </div>

            {modal === 'source' ? (
              <form onSubmit={submitSource} className="space-y-3 text-sm">
                <label className="block">
                  Article code
                  <input required maxLength={40} value={articleCode} onChange={(event) => setArticleCode(event.target.value)} placeholder="KN article code" className="mt-1 w-full rounded border border-[var(--kn-divider)] bg-[var(--kn-surface)] p-2" />
                </label>
                <label className="block">
                  Email address
                  <input required type="email" maxLength={320} value={sourceEmail} onChange={(event) => setSourceEmail(event.target.value)} className="mt-1 w-full rounded border border-[var(--kn-divider)] bg-[var(--kn-surface)] p-2" />
                </label>
                <button type="submit" disabled={sourceSending} className="rounded bg-[#0C399C] px-4 py-2 font-semibold text-white disabled:opacity-60">
                  {sourceSending ? 'Submitting…' : 'Submit request'}
                </button>
                {sourceStatus && <p role="status">{sourceStatus}</p>}
              </form>
            ) : (
              <p className="text-sm text-[var(--kn-muted)] leading-relaxed">
                {modal === 'about'
                  ? 'Kalpit News delivers factual India, Gujarat, and global reporting compiled by the Kalpit News Desk with IST timestamps.'
                  : 'Kalpit News collects only essential session telemetry and reader sign-in data in accordance with DPDP guidelines.'}
              </p>
            )}

          </div>
        </div>
      )}

    </footer>
  );
}
