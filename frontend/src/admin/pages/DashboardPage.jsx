import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ComposedChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, CheckCircle2, Clock, Eye, FileText, Key, Layers } from 'lucide-react';
import { formatIstDate } from '../../utils/formatters';


const DONUT_COLORS = ['#C9A227', '#5C9FE6', '#D66C91', '#3AB8A2', '#9D82D9'];
const AXIS_STYLE = { fontSize: 11, fill: 'var(--text-muted)' };
const TOOLTIP_STYLE = { backgroundColor: 'var(--vd-surface)', borderColor: 'var(--divider)', color: 'var(--text-primary)' };
const formatNumber = (value) => value?.toLocaleString('en-IN') ?? 'Unavailable';
const formatPercent = (value) => value == null ? 'Unavailable' : `${value}%`;

const NextPublishCountdown = React.memo(function NextPublishCountdown({ automationStatus }) {
  const [countdown, setCountdown] = useState(null);

  useEffect(() => {
    if (!automationStatus?.is_running) {
      setCountdown(null);
      return;
    }
    const computeRemaining = () => {
      if (automationStatus?.next_run_at) {
        const targetMs = new Date(automationStatus.next_run_at).getTime();
        if (!Number.isNaN(targetMs)) {
          return Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
        }
      }
      return null;
    };
    setCountdown(computeRemaining());
    const id = setInterval(() => {
      setCountdown((prev) => (prev !== null && prev > 0 ? prev - 1 : computeRemaining()));
    }, 1000);
    return () => clearInterval(id);
  }, [automationStatus?.is_running, automationStatus?.next_run_at, automationStatus?.seconds_until_next_run]);

  if (!automationStatus) return <>Unavailable</>;
  if (!automationStatus.is_running) return <>Paused</>;
  if (countdown == null) return <>Pending</>;
  const m = Math.floor(countdown / 60);
  const s = countdown % 60;
  return <>{`${m}m ${String(s).padStart(2, '0')}s`}</>;
});

export default React.memo(function DashboardPage({
  articles = [], trafficData = null, automationStatus = null, dailyTarget = 200,
  serverHealth = null, dashboardData = null, dashboardError = false,
}) {
  const [trafficDays, setTrafficDays] = useState(7);
  const publishTimeline = useMemo(() => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
    const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' });
    const today = day.format(new Date());
    const buckets = Array.from({ length: 24 }, (_, index) => ({
      hour: `${index}:00`,
      published: 0,
      target: Number((dailyTarget / 24).toFixed(1)),
    }));
    articles.forEach(({ status, published_at }) => {
      if (status !== 'PUBLISHED' || !published_at) return;
      const date = new Date(published_at);
      if (day.format(date) === today) buckets[Number(hour.format(date))].published += 1;
    });
    return buckets;
  }, [articles, dailyTarget]);

  const publishedToday = useMemo(() => {
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    return articles.filter((a) => {
      if (a.status !== 'PUBLISHED' || !a.published_at) return false;
      const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(a.published_at));
      return d === todayStr;
    }).length;
  }, [articles]);

  const readyBuffer = articles.filter((a) => a.status === 'READY').length;
  const outcomes = dashboardData?.outcomes;
  const recordedRuns = outcomes ? outcomes.published + outcomes.held + outcomes.failed : 0;
  const passRate = recordedRuns ? `${Math.round(outcomes.published * 100 / recordedRuns)}%` : 'No runs';
  const avgReadSec = trafficData?.summary?.avg_duration_seconds;
  const providers = serverHealth?.providers;
  const healthyProviders = providers?.filter(({ configured, status_code }) =>
    configured && status_code >= 200 && status_code < 300
  ).length;
  const failures = automationStatus?.failure_reasons;
  const trafficSeries = dashboardData?.daily_visits.slice(-trafficDays);
  const alerts = [
    ...(dashboardData?.alerts ?? []).map(({ id, reason, time }) => ({ id: `pipeline-${id}`, label: reason.replaceAll('_', ' '), time })),
    ...(providers ?? []).filter(({ configured, checked_at, status_code }) => configured && checked_at && !(status_code >= 200 && status_code < 300))
      .map(({ name, checked_at, status_code }) => ({
        id: name, label: `${name}: ${status_code ? `HTTP ${status_code}` : 'Connection failed'}`, time: checked_at,
      })),
  ].sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 8);

  const kpis = [
    { label: 'Total articles written', value: articles.length.toLocaleString(), icon: FileText, tone: 'text-[#C9A227]' },
    { label: 'Published today', value: `${publishedToday} / ${dailyTarget}`, icon: CheckCircle2, tone: 'text-[#C9A227]' },
    { label: 'Ready buffer', value: readyBuffer, icon: Layers, tone: 'text-[var(--text-primary)]' },
    { label: 'Pass rate (24h)', value: outcomes ? passRate : 'Unavailable', icon: Activity, tone: 'text-emerald-600' },
    { label: 'Next publish', value: <NextPublishCountdown automationStatus={automationStatus} />, icon: Clock, tone: 'text-[#C9A227]' },
    { label: 'Visits today (IST)', value: formatNumber(dashboardData?.visits_today), icon: Eye, tone: 'text-[var(--text-primary)]' },
    { label: 'In review', value: articles.filter((article) => article.status === 'IN_REVIEW').length, icon: Eye, tone: 'text-[#C9A227]' },
    { label: 'Live now', value: trafficData?.active_sessions ?? 'Unavailable', icon: Activity, tone: 'text-emerald-600' },
    { label: 'Avg read time', value: avgReadSec == null ? 'No data' : `${Math.floor(avgReadSec / 60)}m ${avgReadSec % 60}s`, icon: Clock, tone: 'text-[var(--text-primary)]' },
    { label: 'API keys healthy', value: providers ? `${healthyProviders} / ${providers.length}` : 'Unavailable', icon: Key, tone: 'text-[#C9A227]' },
  ];

  const sourcesDonut = useMemo(() => {
    const src = Array.isArray(trafficData?.by_source)
      ? trafficData.by_source
      : Array.isArray(trafficData?.sources)
        ? trafficData.sources
        : [];
    const sourceCounts = new Map();
    for (const source of src) {
      if (source.count <= 0) continue;
      const name = source.source_name || 'Direct';
      sourceCounts.set(name, (sourceCounts.get(name) ?? 0) + source.count);
    }
    return [...sourceCounts].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [trafficData]);

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b-2 border-[#C9A227]">
        <span className="vd-label-sc block">Overview</span>
        <h1 className="font-editorial text-2xl font-bold">Kalpit News Control Dashboard</h1>
      </div>
      {dashboardError && <p role="alert" className="vd-card p-3 text-sm">Dashboard analytics could not be refreshed.</p>}

      {/* 8 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="vd-card p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>{k.label}</span>
                <Icon className={`w-4 h-4 ${k.tone}`} />
              </div>
              <p className="text-2xl font-bold tabular-nums">{k.value}</p>
            </div>
          );
        })}
      </div>

      {/* 24h Publish Timeline (Navy bars, Gold target line, Oxblood failures) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 min-w-0 vd-card p-5">
          <h2 className="font-editorial text-base font-bold mb-3">Today's Publish Timeline vs Target (IST)</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%" debounce={150}>
              <ComposedChart data={publishTimeline}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--divider)" />
                <XAxis dataKey="hour" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                <Tooltip contentStyle={{ backgroundColor: 'var(--vd-surface)', borderColor: 'var(--divider)', color: 'var(--text-primary)' }} />
                <Bar isAnimationActive={false} dataKey="published" fill="#C9A227" radius={[4, 4, 0, 0]} name="Published" />
                <Line isAnimationActive={false} type="monotone" dataKey="target" stroke="#5C9FE6" strokeWidth={2} dot={false} name="Target" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="vd-card p-5">
          <h2 className="font-editorial text-base font-bold mb-3">Traffic Sources</h2>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%" debounce={150}>
              <PieChart>
                <Pie isAnimationActive={false} data={sourcesDonut} dataKey="value" nameKey="name" innerRadius={45} outerRadius={78} paddingAngle={2} stroke="var(--vd-surface)">
                  {sourcesDonut.map((_, i) => (
                    <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={{ color: 'var(--text-primary)' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1 text-xs">
            {sourcesDonut.length === 0 && <p>No recorded traffic sources.</p>}
            {sourcesDonut.map((s, i) => (
              <div key={s.name} className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: DONUT_COLORS[i % DONUT_COLORS.length] }} />
                  {s.name}
                </span>
                <span className="font-semibold tabular-nums">{s.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <section className="vd-card min-w-0 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-editorial text-base font-bold">Traffic by Day (IST)</h2>
          <div className="flex gap-2" aria-label="Traffic chart range" role="group">
            {[7, 30].map((days) => (
              <button key={days} type="button" aria-pressed={trafficDays === days}
                onClick={() => setTrafficDays(days)}
                className="rounded-lg border border-[var(--divider)] px-3 py-1.5 text-xs aria-pressed:bg-[#14213D] aria-pressed:text-[#C9A227]">
                {days} days
              </button>
            ))}
          </div>
        </div>
        {trafficSeries ? (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trafficSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--divider)" />
                <XAxis dataKey="date" tick={AXIS_STYLE} tickFormatter={(date) => date.slice(5)} minTickGap={18} />
                <YAxis tick={AXIS_STYLE} allowDecimals={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Line type="monotone" dataKey="visits" name="Visits" stroke="#5C9FE6" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="text-sm text-[var(--text-muted)]">Traffic history unavailable.</p>}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="vd-card min-w-0 p-5">
          <h2 className="mb-3 font-editorial text-base font-bold">Top 10 Articles (24h)</h2>
          {dashboardData?.top_articles.length ? (
            <ol className="divide-y divide-[var(--divider)] text-sm">
              {dashboardData.top_articles.map(({ slug, title, category, visits }) => (
                <li key={slug} className="flex items-start justify-between gap-4 py-2">
                  <div className="min-w-0">
                    <a href={`/news/${encodeURIComponent(slug)}`} target="_blank" rel="noopener noreferrer" className="font-semibold hover:underline">{title}</a>
                    <p className="text-xs text-[var(--text-muted)]">{category}</p>
                  </div>
                  <span className="shrink-0 tabular-nums">{formatNumber(visits)} visits</span>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-[var(--text-muted)]">{dashboardData ? 'No article visits recorded in the last 24 hours.' : 'Article rankings unavailable.'}</p>}
        </section>

        <section className="vd-card min-w-0 p-5">
          <h2 className="mb-3 font-editorial text-base font-bold">Category Performance (24h)</h2>
          {dashboardData?.category_performance.length ? (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--divider)] text-xs text-[var(--text-muted)]">
                <tr><th className="py-2">Category</th><th className="py-2 text-right">Published</th><th className="py-2 text-right">Visits</th></tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider)]">
                {dashboardData.category_performance.map(({ category, published, visits }) => (
                  <tr key={category}><th scope="row" className="py-2 font-semibold">{category}</th><td className="py-2 text-right tabular-nums">{formatNumber(published)}</td><td className="py-2 text-right tabular-nums">{formatNumber(visits)}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-[var(--text-muted)]">{dashboardData ? 'No category activity recorded in the last 24 hours.' : 'Category performance unavailable.'}</p>}
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="vd-card p-5 space-y-3">
          <h2 className="font-editorial text-base font-bold">Pass and Fail Reasons (24h)</h2>
          {outcomes && (
            <dl className="grid grid-cols-3 gap-2 text-xs">
              {Object.entries(outcomes).map(([label, count]) => (
                <div key={label} className="rounded-lg border border-[var(--divider)] p-2">
                  <dt className="capitalize text-[var(--text-muted)]">{label}</dt><dd className="font-bold tabular-nums">{formatNumber(count)}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="space-y-2 text-xs">
            {failures?.length ? failures.map(({ reason, count }) => (
              <div key={reason} className="flex justify-between gap-3 border-b border-[var(--divider)] py-1.5 last:border-0">
                <span>{reason.replaceAll('_', ' ')}</span><strong>{count}</strong>
              </div>
            )) : failures ? 'No failures recorded in the last 24 hours.' : 'Failure history unavailable.'}
          </div>
        </div>

        <div className="vd-card p-5 space-y-3">
          <h2 className="font-editorial text-base font-bold">API Key Health</h2>
          <div className="space-y-2 text-xs">
            {providers ? providers.map(({ name, configured, status_code, checked_at }) => {
              let status = 'Missing key';
              if (configured && !checked_at) status = 'Awaiting first request';
              if (configured && checked_at) {
                if (status_code == null) status = 'Connection failed';
                else status = status_code >= 200 && status_code < 300 ? 'Healthy' : `HTTP ${status_code}`;
              }
              return (
                <div key={name} title={checked_at ? new Date(checked_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST' : undefined} className="flex justify-between gap-3 border-b border-[var(--divider)] py-1.5 last:border-0">
                  <span>{name}</span><strong>{status}</strong>
                </div>
              );
            }) : 'Provider status unavailable.'}
          </div>
        </div>

      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="vd-card p-5">
          <h2 className="mb-3 font-editorial text-base font-bold">Server Health</h2>
          <dl className="grid grid-cols-3 gap-3">
            {Object.entries({ CPU: serverHealth?.cpu_percent, RAM: serverHealth?.ram_percent, Disk: serverHealth?.disk_percent }).map(([label, value]) => (
              <div key={label} className="rounded-lg border border-[var(--divider)] p-3">
                <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
                <dd className="font-bold tabular-nums">{formatPercent(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="vd-card p-5">
          <h2 className="mb-3 font-editorial text-base font-bold">Latest Alerts</h2>
          {alerts.length ? (
            <ul className="divide-y divide-[var(--divider)] text-sm">
              {alerts.map(({ id, label, time }) => (
                <li key={id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{label}</span><time dateTime={time} className="text-xs text-[var(--text-muted)]">{formatIstDate(time)}</time>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-[var(--text-muted)]">{dashboardData && serverHealth ? 'No recent alerts.' : 'Alert data unavailable.'}</p>}
        </section>
      </div>
    </div>
  );
});
