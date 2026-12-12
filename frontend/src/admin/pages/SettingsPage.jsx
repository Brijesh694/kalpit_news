import React, { useState } from 'react';
import { formatIstDate } from '../../utils/formatters';

const sections = { general: 'General', publishing: 'Publishing', hero: 'Hero', languages: 'Languages', integrations: 'Integrations', notifications: 'Notifications', ads: 'Ads' };
const inputClass = 'block w-full rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-3 py-2 text-sm';
const button = 'rounded-lg border border-[var(--divider)] px-4 py-2 text-sm font-semibold disabled:opacity-50';
const primary = button + ' bg-[#14213D] text-[#C9A227]';

function Input({ label, value, set, type = 'text', ...props }) {
  return <label className="block space-y-1 text-sm">
    <span className="font-semibold">{label}</span>
    <input className={inputClass} type={type} value={value ?? ''} onChange={(event) => set(event.target.value)} {...props} />
  </label>;
}

function Toggle({ checked, set, children, disabled }) {
  return <label className="flex items-center gap-2 text-sm">
    <input type="checkbox" checked={Boolean(checked)} disabled={disabled} onChange={(event) => set(event.target.checked)} /> {children}
  </label>;
}

function Providers({ providers }) {
  return <div className="overflow-x-auto rounded-lg border border-[var(--divider)]">
    <table className="w-full text-left text-xs">
      <thead className="border-b border-[var(--divider)]">
        <tr><th className="p-3">Provider</th><th className="p-3">Masked key</th><th className="p-3">Last status</th></tr>
      </thead>
      <tbody className="divide-y divide-[var(--divider)]">
        {providers.map((row) => {
          const status = !row.configured ? 'Missing' : !row.checked_at ? 'Awaiting first request'
            : row.status_code == null ? 'Connection error' : row.status_code < 300 && row.status_code >= 200 ? 'Healthy' : 'HTTP ' + row.status_code;
          return <tr key={row.name}>
            <th className="p-3" scope="row">{row.name}</th>
            <td className="p-3 font-mono">{row.masked_key || '—'}</td>
            <td className="p-3" title={row.checked_at ? formatIstDate(row.checked_at) : undefined}>{status}</td>
          </tr>;
        })}
      </tbody>
    </table>
  </div>;
}

function normalizeSocialUrl(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (/^http:\/\//i.test(trimmed)) return 'https://' + trimmed.slice(7);
  if (!/^https?:\/\//i.test(trimmed)) return 'https://' + trimmed;
  return trimmed;
}

function draftFor(section, settings) {
  const draft = { ...settings[section] };
  if (section === 'publishing') draft.shares = Object.fromEntries(settings.categories.map((row) => [row.id, row.daily_share]));
  if (section === 'notifications') draft.recipients = Object.fromEntries(Object.entries(draft.recipients).map(([key, values]) => [key, values.join(', ')]));
  return draft;
}

export default function SettingsPage({ settings, onSave, onTestSmtp }) {
  const [section, setSection] = useState('general');
  const [draft, setDraft] = useState(() => draftFor('general', settings));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState('');
  const [smtpMessage, setSmtpMessage] = useState('');
  const set = (key, value) => { setDraft((current) => ({ ...current, [key]: value })); setMessage(''); };
  const nested = (field, key, value) => set(field, { ...draft[field], [key]: value });
  const total = Object.values(draft.shares ?? {}).reduce((sum, value) => sum + Number(value), 0);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      const value = { ...draft };
      if (section === 'general') {
        value.social_links = Object.fromEntries(
          Object.entries(value.social_links || {}).map(([key, url]) => [key, normalizeSocialUrl(url)]),
        );
      }
      if (section === 'notifications') {
        value.recipients = Object.fromEntries(Object.entries(value.recipients).map(([event, emails]) => [
          event, emails.split(/[,;\n]/).map((email) => email.trim()).filter(Boolean),
        ]));
      }
      if (await onSave(section, value)) setMessage('Settings saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <h1 className="border-b-2 border-[#C9A227] pb-2 font-editorial text-2xl font-bold">Platform Settings</h1>
      <nav className="flex flex-wrap gap-2" aria-label="Settings sections">
        {Object.entries(sections).map(([key, label]) => (
          <button key={key} type="button" disabled={saving || testing} aria-pressed={section === key} className={section === key ? primary : button}
            onClick={() => { setSection(key); setDraft(draftFor(key, settings)); setMessage(''); }}>{label}</button>
        ))}
      </nav>
      <form className="vd-card space-y-5 p-5" onSubmit={save}>
        <h2 className="font-editorial text-lg font-bold">{sections[section]}</h2>
        {section === 'general' && <>
          <Input label="Site name" required maxLength={100} value={draft.site_name} set={(value) => set('site_name', value)} />
          <div className="grid gap-3 md:grid-cols-2">
            <Input label="Light-theme logo path or HTTPS URL" value={draft.logo_light} set={(value) => set('logo_light', value)} maxLength={500} />
            <Input label="Dark-theme logo path or HTTPS URL" value={draft.logo_dark} set={(value) => set('logo_dark', value)} maxLength={500} />
          </div>
          <fieldset className="grid gap-3 md:grid-cols-2">
            <legend className="mb-2 font-semibold">Social links</legend>
            <p className="text-xs text-[var(--text-muted)] md:col-span-2">
              Links saved here appear directly on the footer social media icons.
            </p>
            {Object.entries(settings.social_options).map(([key, label]) => (
              <Input
                key={key}
                label={label}
                type="text"
                inputMode="url"
                placeholder={`https://${key === 'x' ? 'x.com' : key + '.com'}/your-page`}
                value={draft.social_links[key]}
                set={(value) => nested('social_links', key, value)}
              />
            ))}
          </fieldset>
          <fieldset className="grid gap-3 md:grid-cols-2">
            <legend className="mb-2 font-semibold">Grievance officer</legend>
            <Input label="Name" value={draft.grievance_name} set={(value) => set('grievance_name', value)} maxLength={120} />
            <Input label="Email" type="email" value={draft.grievance_email} set={(value) => set('grievance_email', value)} />
          </fieldset>
        </>}
        {section === 'publishing' && <>
          <div className="grid gap-3 md:grid-cols-3">
            <Input label="Daily publish target" type="number" min={200} max={10000} required value={draft.daily_limit} set={(value) => set('daily_limit', value)} />
            <Input label="Base interval (seconds)" type="number" min={60} max={86400} required value={draft.interval_seconds} set={(value) => set('interval_seconds', value)} />
            <label className="block space-y-1 text-sm"><span className="font-semibold">Cadence mode</span>
              <select className={inputClass} value={draft.cadence_mode} onChange={(event) => set('cadence_mode', event.target.value)}>
                <option value="even">Even across 24 hours</option><option value="daytime">Daytime weighted (06:00–23:00 IST)</option>
              </select>
            </label>
          </div>
          <fieldset className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <legend className="mb-2 font-semibold">Category mix · {total}% / 100%</legend>
            {settings.categories.map((row) => <Input key={row.id} label={row.name + ' (%)'} type="number" min={0} max={100} required value={draft.shares[row.id]} set={(value) => nested('shares', row.id, value)} />)}
          </fieldset>
        </>}
        {section === 'hero' && <div className="grid gap-3 md:grid-cols-2">
          <Input label="Ranking half-life (hours)" type="number" step="0.25" min={0.25} max={168} required value={draft.half_life_hours} set={(value) => set('half_life_hours', value)} />
          <Input label="Maximum hero age (hours)" type="number" step="0.25" min={0.25} max={168} required value={draft.max_hero_hours} set={(value) => set('max_hero_hours', value)} />
        </div>}
        {section === 'languages' && <>
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="mb-3 font-semibold">Enabled languages for article generation</legend>
            {Object.entries(settings.language_options).map(([key, label]) => (
              <Toggle key={key} disabled={key === 'en'} checked={draft.enabled.includes(key)} set={(checked) => set('enabled', checked ? [...draft.enabled, key] : draft.enabled.filter((language) => language !== key))}>{label}</Toggle>
            ))}
          </fieldset>
          <Toggle checked={draft.indexing_enabled} set={(value) => set('indexing_enabled', value)}>Allow search engines to index articles in enabled non-English languages</Toggle>
        </>}
        {section === 'integrations' && <>
          <Providers providers={settings.providers} />
          <div className="grid gap-3 md:grid-cols-2">
            <Input label="GA4 measurement ID" placeholder="G-…" value={draft.ga4_id} set={(value) => set('ga4_id', value)} />
            <Input label="Microsoft Clarity project ID" value={draft.clarity_id} set={(value) => set('clarity_id', value)} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>SMTP {settings.smtp_configured ? 'configured' : 'unconfigured'}</span>
            <button type="button" className={button} disabled={testing || saving} onClick={async () => {
              setTesting(true);
              setSmtpMessage('');
              try {
                const result = await onTestSmtp();
                if (result) setSmtpMessage(result.message);
              } finally { setTesting(false); }
            }}>{testing ? 'Testing…' : 'Test SMTP connection'}</button>
            {smtpMessage && <p role="status">{smtpMessage}</p>}
          </div>
        </>}
        {section === 'notifications' && <>
          <fieldset className="grid gap-3 md:grid-cols-2">
            <legend className="mb-2 font-semibold">Recipients by event</legend>
            <p className="mb-1 text-xs text-[var(--text-muted)] md:col-span-2">Separate email addresses with commas. Leave an event blank to disable its email.</p>
            {Object.entries(settings.email_events).map(([key, label]) => <Input key={key} label={label} value={draft.recipients[key]} set={(value) => nested('recipients', key, value)} />)}
          </fieldset>
          <fieldset className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <legend className="mb-2 font-semibold">Alert thresholds</legend>
            {[
              ['buffer_below', 'Ready articles below', 1, 10000], ['behind_by', 'Behind target by articles', 1, 10000],
              ['pass_rate_below', 'Pass rate below (%)', 0, 100], ['disk_above', 'Disk usage at or above (%)', 1, 100],
              ['ram_above', 'RAM usage at or above (%)', 1, 100],
            ].map(([key, label, min, max]) => <Input key={key} label={label} type="number" min={min} max={max} required value={draft[key]} set={(value) => set(key, value)} />)}
          </fieldset>
        </>}
        {section === 'ads' && <>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">Reserved ad slots</legend>
            {Object.entries(settings.ad_slots).map(([key, label]) => <Toggle key={key} checked={draft.slots[key]} set={(value) => nested('slots', key, value)}>{label}</Toggle>)}
          </fieldset>
          <label className="block space-y-1 text-sm"><span className="font-semibold">ads.txt</span>
            <textarea rows={8} maxLength={20000} className={inputClass + ' font-mono'} value={draft.ads_txt} onChange={(event) => set('ads_txt', event.target.value)} />
          </label>
        </>}
        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--divider)] pt-4">
          <button type="submit" className={primary} disabled={saving || testing || (section === 'publishing' && total !== 100)}>{saving ? 'Saving…' : 'Save ' + sections[section]}</button>
          {message && <p role="status" className="text-sm font-semibold">{message}</p>}
        </div>
      </form>
    </div>
  );
}
