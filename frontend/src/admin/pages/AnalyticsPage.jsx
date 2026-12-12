import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, RefreshCw } from 'lucide-react';
import BrandLoader from '../../components/BrandLoader';
import { formatDuration, formatIstDate } from '../../utils/formatters';

const geography = new Intl.DisplayNames(['en'], { type: 'region' });
const languages = new Intl.DisplayNames(['en'], { type: 'language' });
const number = new Intl.NumberFormat('en-IN');
const column = (key, label, kind) => ({ key, label, kind });
const visits = column('visits', 'Visits', 'number');
const referrers = [column('source', 'Source'), column('type', 'Type', 'label'), column('referrer', 'Referrer domain'), visits];
const views = {
  overview: { title: 'Overview', columns: [column('date', 'Date'), visits, column('sessions', 'Sessions', 'number')], chart: 'date' },
  articles: {
    title: 'Per article',
    columns: [
      column('rank', '#', 'rank'),
      column('article', 'Article', 'article'),
      column('category', 'Category'),
      column('readers', 'Persons read', 'number'),
      visits,
      column('avg_read_seconds', 'Avg read time', 'duration'),
      column('total_read_seconds', 'Total read time', 'duration'),
    ],
    chart: 'article',
    metric: 'readers',
  },
  pages: { title: 'Per page type', columns: [column('name', 'Page type'), visits], chart: 'name' },
  categories: { title: 'Per category', columns: [column('name', 'Category'), visits], chart: 'name' },
  languages: { title: 'Per language', columns: [column('name', 'Language', 'language'), visits], chart: 'name' },
  referrers: { title: 'Sources / referrers', columns: referrers, chart: 'referrer' },
  search_engines: { title: 'Search engines', columns: referrers, chart: 'source' },
  ai_traffic: { title: 'AI tools & bots', columns: referrers, chart: 'source' },
  devices: { title: 'Devices', columns: [column('name', 'Device'), visits], chart: 'name' },
  locations: { title: 'Countries / cities', columns: [column('country', 'Country', 'country'), column('city', 'City'), visits], chart: 'country' },
  keywords: { title: 'Search keywords', columns: [column('query', 'Query'), column('clicks', 'Clicks', 'number'), column('impressions', 'Impressions', 'number'), column('ctr', 'CTR (%)', 'number'), column('position', 'Avg position', 'number')], chart: 'query', metric: 'clicks' },
  realtime: { title: 'Real-time', columns: [column('page', 'Page'), column('device', 'Device'), column('source', 'Source'), column('last_seen', 'Last seen (IST)', 'timestamp')] },
};
const PAGE_SIZE = 25;
const styles = { backgroundColor: 'var(--vd-surface)', color: 'var(--text-primary)', borderColor: 'var(--divider)' };
const inputClass = 'rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-3 py-2 text-sm';
const button = 'inline-flex items-center gap-2 rounded-lg border border-[var(--divider)] px-3 py-2 text-sm font-semibold disabled:opacity-50';

function readable(value, kind) {
  if (value == null) return '—';
  if (kind === 'rank') return '#' + value;
  if (kind === 'duration') return formatDuration(value);
  if (kind === 'number') return number.format(value);
  if (kind === 'timestamp') return formatIstDate(value);
  if (kind === 'label') return value.replaceAll('_', ' ');
  if (kind === 'country' || kind === 'language') {
    try { return (kind === 'country' ? geography : languages).of(value) || value; } catch { return value; }
  }
  return String(value);
}

function csvValue(value) {
  if (value == null) return '""';
  const text = String(value);
  const safe = typeof value === 'string' && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function exportReport(view, columns, report) {
  const header = columns.map(({ label }) => csvValue(label)).join(',');
  const lines = report.rows.map((row) => columns.map(({ key }) => csvValue(row[key])).join(','));
  const url = URL.createObjectURL(new Blob(['\uFEFF', header, '\r\n', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  const suffix = report.start_date ? '-' + report.start_date + '-to-' + report.end_date : '';
  link.download = 'kalpit-news-' + view + suffix + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ReportChart({ spec, rows, daily }) {
  if (!spec.chart || !rows.length) return null;
  const metric = spec.metric || 'visits';
  const data = (daily ? rows : rows.slice(0, 12)).map((row) => ({
    label: readable(row[spec.chart], spec.columns.find(({ key }) => key === spec.chart)?.kind),
    value: row[metric],
  }));
  return (
    <section className="vd-card min-w-0 p-4" aria-label={spec.title + ' chart'}>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--divider)" />
            <XAxis dataKey="label" minTickGap={16} tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
              tickFormatter={(label) => daily ? label.slice(5) : label.length > 16 ? label.slice(0, 15) + '…' : label} />
            <YAxis allowDecimals={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
            <Tooltip contentStyle={styles} />
            <Bar isAnimationActive={false} dataKey="value" name={metric === 'clicks' ? 'Clicks' : metric === 'readers' ? 'Persons read' : 'Visits'} fill="#C9A227" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function ReportTable({ view, spec, rows, page, onPageChange }) {
  const lastPage = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const activePage = Math.min(page, lastPage);
  const offset = (activePage - 1) * PAGE_SIZE;

  return (
    <section className="vd-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="border-b border-[var(--divider)] text-xs text-[var(--text-muted)]">
            <tr>{spec.columns.map(({ key, label }) => <th key={key} scope="col" className="whitespace-nowrap px-4 py-3">{label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-[var(--divider)]">
            {rows.slice(offset, offset + PAGE_SIZE).map((row, index) => (
              <tr key={row.slug || offset + index}>
                {spec.columns.map(({ key, kind }) => (
                  <td className="px-4 py-3 tabular-nums" key={key}>
                    {kind === 'article' && row.slug ? (
                      <a className="font-semibold hover:underline" href={'/news/' + encodeURIComponent(row.slug)} target="_blank" rel="noopener noreferrer">{row[key]}</a>
                    ) : readable(row[key], kind)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--divider)] px-4 py-3 text-xs">
        <span>{number.format(rows.length)} {view === 'realtime' ? 'recent sessions shown' : 'rows'}</span>
        {lastPage > 1 && <div className="flex items-center gap-2">
          <button type="button" disabled={activePage === 1} className={button} onClick={() => onPageChange(activePage - 1)}>Previous</button>
          <span>{activePage} / {lastPage}</span>
          <button type="button" disabled={activePage === lastPage} className={button} onClick={() => onPageChange(activePage + 1)}>Next</button>
        </div>}
      </div>
    </section>
  );
}

export default function AnalyticsPage({ onRequest }) {
  const [view, setView] = useState('overview');
  const [range, setRange] = useState({ days: 30 });
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const realtime = view === 'realtime';
  const spec = views[view];

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    setLoading(true);
    setError('');
    setReport(null);
    setPage(1);
    const fetchReport = async () => {
      if (pending) return;
      pending = true;
      try {
        const data = await onRequest(view, range, controller.signal);
        if (!controller.signal.aborted) { setReport(data); setError(''); }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        pending = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    fetchReport();
    const timer = realtime ? setInterval(() => {
      if (document.visibilityState === 'visible') fetchReport();
    }, 15000) : null;
    return () => { controller.abort(); if (timer) clearInterval(timer); };
  }, [view, range, revision, realtime, onRequest]);

  const rows = report?.rows ?? [];
  const summary = report?.summary;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#C9A227] pb-2">
        <h1 className="font-editorial text-2xl font-bold">Analytics</h1>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setRevision((value) => value + 1)} className={button}><RefreshCw className="h-4 w-4" /> Refresh</button>
          <button type="button" disabled={loading || rows.length === 0} onClick={() => exportReport(view, spec.columns, report)} className={button + ' bg-[#14213D] text-[#C9A227]'}><Download className="h-4 w-4" /> Export CSV</button>
        </div>
      </div>

      <nav aria-label="Analytics reports" className="flex flex-wrap gap-2">
        {Object.entries(views).map(([id, item]) => (
          <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)} className={button + (view === id ? ' bg-[#14213D] text-[#C9A227]' : ' bg-[var(--vd-surface)]')}>{item.title}</button>
        ))}
      </nav>

      {!realtime && (
        <form className="vd-card flex flex-wrap items-end gap-3 p-4" onSubmit={(event) => {
          event.preventDefault();
          setRange({ days: range.days, startDate, endDate });
        }}>
          <label className="grid gap-1 text-xs">Preset<select aria-label="Date preset" value={range.startDate ? '' : range.days} className={inputClass}
            onChange={(event) => { setStartDate(''); setEndDate(''); setRange({ days: Number(event.target.value) }); }}>
            {range.startDate && <option value="" disabled>Custom range</option>}
            <option value={1}>Today</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option><option value={365}>Last 365 days</option>
          </select></label>
          <label className="grid gap-1 text-xs">From<input required type="date" value={startDate} max={endDate || undefined} onChange={(event) => setStartDate(event.target.value)} className={inputClass} /></label>
          <label className="grid gap-1 text-xs">To<input required type="date" value={endDate} min={startDate || undefined} onChange={(event) => setEndDate(event.target.value)} className={inputClass} /></label>
          <button type="submit" className={button}>Apply date range</button>
          {report?.start_date && <p className="text-xs text-[var(--text-muted)]">{report.start_date} to {report.end_date} · {report.time_zone}</p>}
        </form>
      )}

      {loading && <BrandLoader label="Loading analytics…" className="py-8" />}
      {error && <p role="alert" className="vd-card p-4 text-sm">{error}</p>}
      {summary && (
        <dl className={`grid gap-3 ${view === 'articles' ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
          {(realtime ? [['Active sessions', summary.active_sessions]] : view === 'articles' ? [
            ['Articles read', summary.articles, 'number'],
            ['Persons read', summary.readers, 'number'],
            ['Total visits', summary.visits, 'number'],
            ['Avg read time', summary.avg_read_seconds, 'duration'],
          ] : [
            ['Total visits', summary.visits, 'number'], ['Sessions in range', summary.sessions, 'number'], ['Avg article read time (seconds)', summary.avg_read_seconds, 'number'],
          ]).map(([label, value, kind = 'number']) => (
            <div key={label} className="vd-card p-4">
              <dt className="text-xs text-[var(--text-muted)]">{label}</dt><dd className="text-xl font-bold">{readable(value, kind)}</dd>
            </div>
          ))}
        </dl>
      )}
      {realtime && <p className="text-xs text-[var(--text-muted)]">Sessions seen in the last 90 seconds. Refreshes every 15 seconds.</p>}
      {view === 'locations' && <p className="text-xs text-[var(--text-muted)]">Unknown means no location data was recorded.</p>}
      {view === 'keywords' && <p className="text-xs text-[var(--text-muted)]">Google Search Console uses Pacific Time and can omit some queries.</p>}
      {report && (
        rows.length ? <>
          <ReportChart spec={spec} rows={rows} daily={view === 'overview'} />
          <ReportTable view={view} spec={spec} rows={rows} page={page} onPageChange={setPage} />
        </> : <p className="vd-card p-4 text-sm">{report.notice || 'No data for this report.'}</p>
      )}
    </div>
  );
}
