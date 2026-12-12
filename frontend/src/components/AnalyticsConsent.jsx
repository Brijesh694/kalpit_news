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

  if ((!ga4 && !clarity) || (decision && !preferencesOpen)) return null;
  return (
    <aside aria-label="Analytics preferences" className="kn-card fixed bottom-4 left-4 right-4 z-50 max-w-lg space-y-3 p-4 shadow-xl">
      <h2 className="font-bold">Analytics preferences</h2>
      <p className="text-sm">Allow optional analytics to help us understand how the site is used.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => choose('declined')} className="rounded border border-[var(--kn-divider)] px-3 py-2 text-sm">Decline</button>
        <button type="button" onClick={() => choose('accepted')} className="rounded bg-[#0C399C] px-3 py-2 text-sm text-white">Allow analytics</button>
      </div>
    </aside>
  );
}
