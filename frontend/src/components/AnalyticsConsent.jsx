import { Cookie } from 'lucide-react';
import React, { useEffect, useState } from 'react';

const CONSENT_KEY = 'kn_analytics_consent';
const denied = { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };

function addScript(id, src) {
  if (document.getElementById(id)) return;
  const script = document.createElement('script');
  script.id = id;
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

export default function AnalyticsConsent({ integrations, preferencesOpen, onClose }) {
  const [decision, setDecision] = useState(() => {
    try { return localStorage.getItem(CONSENT_KEY); } catch { return null; }
  });
  const ga4 = integrations?.ga4_id;
  const clarity = integrations?.clarity_id;

  useEffect(() => {
    if (decision !== 'accepted') return;
    if (ga4 && !document.getElementById('kn-ga4')) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
      window.gtag('consent', 'default', denied);
      window.gtag('consent', 'update', { ...denied, analytics_storage: 'granted' });
      window.gtag('js', new Date());
      window.gtag('config', ga4, { allow_google_signals: false });
      addScript('kn-ga4', `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4)}`);
    }
    if (clarity && !document.getElementById('kn-clarity')) {
      window.clarity = window.clarity || function () { (window.clarity.q ||= []).push(arguments); };
      window.clarity('consentv2', { analytics_Storage: 'granted', ad_Storage: 'denied' });
      addScript('kn-clarity', `https://www.clarity.ms/tag/${encodeURIComponent(clarity)}`);
    }
  }, [decision, ga4, clarity]);

  const choose = (choice) => {
    try { localStorage.setItem(CONSENT_KEY, choice); } catch {}
    setDecision(choice);
    onClose();
    if (choice === 'declined' && decision === 'accepted') {
      window.gtag?.('consent', 'update', denied);
      window.clarity?.('consentv2', { analytics_Storage: 'denied', ad_Storage: 'denied' });
      window.location.reload();
    }
  };

  if (decision && !preferencesOpen) return null;
  return (
    <aside aria-labelledby="cookie-title" className="fixed right-3 sm:right-4 w-[calc(100%_-_1.5rem)] bottom-[max(5rem,env(safe-area-inset-bottom))] z-[100] max-h-[calc(100dvh_-_6rem)] max-w-[360px] overflow-auto rounded-xl border border-white/10 bg-[#151927]/95 p-4 text-slate-100 shadow-2xl backdrop-blur-sm">
      <div className="flex items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-violet-500/15 text-violet-400">
          <Cookie size={17} aria-hidden="true" />
        </span>
        <div>
          <h2 id="cookie-title" className="text-sm font-extrabold uppercase leading-5">Cookie &amp; Privacy Settings</h2>
          <p className="mt-1 text-[13px] leading-5 text-slate-300">
            Necessary cookies keep this site working. Optional analytics help us measure readership.
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2 text-[13px] font-bold">
        <button type="button" onClick={() => choose('declined')} className="min-h-10 rounded-lg border border-white/15 bg-[#0e101a] px-3 hover:bg-slate-800">Necessary Only</button>
        <button type="button" onClick={() => choose('accepted')} className="min-h-10 rounded-lg bg-violet-600 px-3 text-white hover:bg-violet-700">Accept All</button>
      </div>
    </aside>
  );
}
