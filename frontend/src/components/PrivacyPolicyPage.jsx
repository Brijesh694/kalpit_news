import React, { useEffect } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

export default function PrivacyPolicyPage({ branding, onBack, onCookieSettings }) {
  const siteName = branding?.site_name || 'Kalpit News';
  const grievanceEmail = branding?.grievance_email || 'desk@kalpitevolution.com';
  const grievanceName = branding?.grievance_name;

  useEffect(() => {
    const previous = document.title;
    document.title = `Privacy Policy | ${siteName}`;
    return () => {
      document.title = previous;
    };
  }, [siteName]);

  return (
    <article className="max-w-4xl mx-auto space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0C399C] hover:underline cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Home
      </button>

      <div className="kn-card p-6 sm:p-10 space-y-8">
        <header className="space-y-3 border-b border-[var(--kn-divider)] pb-6">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0C399C]">
            <ShieldCheck className="w-4 h-4" />
            <span>DPDP &amp; Reader Privacy Notice</span>
          </div>
          <h1 className="kn-headline text-2xl sm:text-4xl tracking-tight">
            Privacy Policy
          </h1>
          <p className="text-xs text-[var(--kn-muted)]">
            Effective Date: December 14, 2026 · Published by {siteName}
          </p>
          <p className="text-sm text-[var(--kn-muted)] leading-relaxed">
            {siteName} respects your privacy and is committed to protecting personal data in
            accordance with India&apos;s Digital Personal Data Protection (DPDP) Act and applicable
            journalistic standards. This policy explains what information we collect when you read
            our stories, subscribe to headline updates, sign in, or contact our editorial desk.
          </p>
        </header>

        <section className="space-y-3">
          <h2 className="kn-headline text-lg sm:text-xl">1. Information We Collect</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm text-[var(--kn-muted)] leading-relaxed">
            <li>
              <strong className="text-[var(--kn-ink)]">Newsletter &amp; Headline Subscriptions:</strong>{' '}
              When you enter your email address in our footer subscription form, we store your email
              address and a unique unsubscribe token so we can send a welcome confirmation and
              latest news headlines.
            </li>
            <li>
              <strong className="text-[var(--kn-ink)]">Reader Sign-In:</strong>{' '}
              If you choose to sign in using email verification or Google Sign-In, we store your
              email address, display name (when provided), and account identifier to maintain your
              reader session.
            </li>
            <li>
              <strong className="text-[var(--kn-ink)]">Source Requests &amp; Comments:</strong>{' '}
              When you submit a source verification request, we collect your email address and the
              requested article code. When you comment on an article, we store the display name and
              comment text you submit.
            </li>
            <li>
              <strong className="text-[var(--kn-ink)]">Essential Usage &amp; Readership Telemetry:</strong>{' '}
              We record basic page visit metrics (such as article slug, path, referrer, device type,
              approximate city/country region, and reading duration) to understand readership and keep
              the news portal reliable.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="kn-headline text-lg sm:text-xl">2. Cookies &amp; Local Browser Storage</h2>
          <p className="text-sm text-[var(--kn-muted)] leading-relaxed">
            We use essential session cookies (such as <code className="text-xs">kalpit_reader_session</code> for
            signed-in readers) and local browser storage (such as liked-article preferences and your
            analytics consent choice). Optional third-party analytics tools (such as Google Analytics
            or Microsoft Clarity, if enabled by {siteName}) are loaded only after you choose{' '}
            <em>Accept All</em> in our consent prompt.
          </p>
          {onCookieSettings && (
            <button
              type="button"
              onClick={onCookieSettings}
              className="text-xs font-bold text-[#0C399C] hover:underline cursor-pointer"
            >
              Manage Cookie &amp; Analytics Settings →
            </button>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="kn-headline text-lg sm:text-xl">3. How We Use &amp; Share Your Data</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm text-[var(--kn-muted)] leading-relaxed">
            <li>To deliver subscribed news headlines, welcome emails, and requested source references.</li>
            <li>To authenticate reader sessions, moderate comments, and prevent spam or abuse.</li>
            <li>To measure overall story performance, improve editorial coverage, and maintain security.</li>
            <li>
              <strong className="text-[var(--kn-ink)]">No Sale of Personal Data:</strong>{' '}
              {siteName} does not sell, rent, or trade your personal email address or reader data to
              data brokers or third-party marketers.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="kn-headline text-lg sm:text-xl">4. External Links &amp; Advertising</h2>
          <p className="text-sm text-[var(--kn-muted)] leading-relaxed">
            Articles and reference disclosures may link to external public sources, official
            bulletins, or third-party websites. {siteName} is not responsible for the privacy
            practices of external sites. Where advertising slots are enabled, standard ad-delivery
            and <code className="text-xs">ads.txt</code> transparency rules apply without sharing
            your private account email with advertisers.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="kn-headline text-lg sm:text-xl">5. Your Rights &amp; Data Retention</h2>
          <p className="text-sm text-[var(--kn-muted)] leading-relaxed">
            We retain personal data only for as long as necessary to provide the service you
            requested or comply with legal obligations. Every newsletter email includes a one-click{' '}
            <strong className="text-[var(--kn-ink)]">Unsubscribe</strong> link to stop future
            headline deliveries immediately. Under applicable data protection law, you may also
            request access, correction, or deletion of your personal information at any time.
          </p>
        </section>

        <section className="space-y-2 border-t border-[var(--kn-divider)] pt-6">
          <h2 className="kn-headline text-lg sm:text-xl">6. Grievance Officer &amp; Contact</h2>
          <p className="text-sm text-[var(--kn-muted)] leading-relaxed">
            For privacy questions, DPDP data requests, or editorial corrections, please contact our{' '}
            {grievanceName ? `Grievance Officer (${grievanceName})` : 'Editorial & Grievance Desk'} at{' '}
            <a
              href={`mailto:${grievanceEmail}`}
              className="font-semibold text-[#0C399C] hover:underline"
            >
              {grievanceEmail}
            </a>
            .
          </p>
        </section>
      </div>
    </article>
  );
}
