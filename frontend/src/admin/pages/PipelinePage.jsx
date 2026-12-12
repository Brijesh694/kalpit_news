import React, { useEffect, useState } from 'react';
import { Pause, Play, RefreshCw } from 'lucide-react';
import { formatIstDate } from '../../utils/formatters';
import BrandLoader from '../../components/BrandLoader';

const TABS = [['live', 'Live'], ['runs', 'Runs'], ['sources', 'Sources'], ['matrix', 'Topic matrix'], ['schedule', 'Schedule'], ['dedup', 'De-dup report']];
const DEDUP_LABELS = {
  source_duplicates: 'Duplicate source URLs',
  story_duplicates: 'Duplicate stories before drafting',
  draft_duplicates: 'Duplicate drafts blocked',
  slug_fixes: 'Conflicting slugs corrected',
};
const field = 'rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-3 py-2 text-sm';
const button = 'inline-flex items-center gap-2 rounded-lg border border-[var(--divider)] px-3 py-2 text-xs font-semibold disabled:opacity-50';
const primary = button + ' bg-[#14213D] text-[#C9A227]';
const PAGE_SIZE = 50;
const textLabel = (value) => value?.replaceAll('_', ' ') || '—';

function RunTable({ runs, stages }) {
  if (!runs.length) return <p className="vd-card p-4 text-sm">No runs found.</p>;
  return (
    <div className="vd-card overflow-x-auto">
      <table className="w-full min-w-[740px] text-left text-xs">
        <thead className="border-b border-[var(--divider)] text-[var(--text-muted)]">
          <tr>{['Started (IST)', 'Origin / topic', 'Stage', 'Result', 'Tokens in / out', 'Latency', 'Error'].map((label) => <th className="p-3" key={label}>{label}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-[var(--divider)]">
          {runs.map((run) => (
            <tr key={run.id}>
              <td className="p-3">{formatIstDate(run.started_at)}</td>
              <td className="p-3"><p className="font-semibold">{run.topic || run.category || 'News discovery'}</p><p className="text-[var(--text-muted)]">{run.trigger}{run.article_code && ' · ' + run.article_code}</p></td>
              <td className="p-3">{stages[run.stage] || textLabel(run.stage)}</td>
              <td className="p-3 capitalize">{textLabel(run.result || run.status)}</td>
              <td className="p-3 tabular-nums">{run.input_tokens?.toLocaleString() ?? '—'} / {run.output_tokens?.toLocaleString() ?? '—'}</td>
              <td className="p-3 tabular-nums">{(run.latency_ms / 1000).toFixed(1)} s</td>
              <td className="p-3">{run.error || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SourcePanel({ rows, categories, busy, mutate }) {
  return (
    <div className="space-y-4">
      <form className="vd-card flex flex-wrap items-end gap-3 p-4" onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (await mutate('sources', 'POST', Object.fromEntries(new FormData(form)))) form.reset();
      }}>
        <label className="grid gap-1 text-xs">Feed name<input name="name" maxLength={120} required className={field} /></label>
        <label className="grid min-w-52 flex-1 gap-1 text-xs">Public HTTPS feed URL<input name="url" type="url" placeholder="https://example.com/rss" maxLength={2048} required className={field} /></label>
        <label className="grid gap-1 text-xs">Category<select name="category" required className={field}>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </select></label>
        <button type="submit" disabled={busy} className={primary}>Add feed</button>
      </form>
      <div className="vd-card divide-y divide-[var(--divider)]">
        {rows.map((source) => (
          <div key={source.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{source.name} · {source.enabled ? 'Enabled' : 'Disabled'}</p>
              {source.url && <p className="break-all text-xs text-[var(--text-muted)]">{source.category} · {source.url}</p>}
              {source.last_test_at && <p className="mt-1 text-xs">{source.last_test_result} · {formatIstDate(source.last_test_at)}</p>}
            </div>
            <div className="flex gap-2">
              <button type="button" disabled={busy} className={button} onClick={() => mutate('sources/' + source.id + '/test', 'POST')}>Test now</button>
              <button type="button" disabled={busy} className={button} onClick={() => mutate('sources/' + source.id, 'PATCH', { enabled: !source.enabled })}>{source.enabled ? 'Disable' : 'Enable'}</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TopicPanel({ matrix, categories, busy, mutate }) {
  const names = Object.fromEntries(matrix.angles.map(({ id, name }) => [id, name]));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {matrix.angles.map((angle) => (
          <div key={angle.id} className="vd-card p-4 text-sm">
            <h2 className="font-semibold">{angle.name}</h2>
            <p className="mt-1 text-[var(--text-muted)]">{angle.open} open · {angle.used} used</p>
          </div>
        ))}
      </div>
      <form className="vd-card flex flex-wrap items-end gap-3 p-4" onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (await mutate('topics', 'POST', Object.fromEntries(new FormData(form)))) form.reset();
      }}>
        <label className="grid min-w-52 flex-1 gap-1 text-xs">Entity<input name="entity" minLength={2} maxLength={150} required className={field} placeholder="e.g. Ahmedabad Metro" /></label>
        <label className="grid gap-1 text-xs">Category<select name="category" required className={field}>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </select></label>
        <label className="grid gap-1 text-xs">Angle<select name="angle" className={field}>
          {matrix.angles.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select></label>
        <button type="submit" disabled={busy} className={primary}>Add entity</button>
      </form>
      <ul className="vd-card max-h-96 divide-y divide-[var(--divider)] overflow-y-auto">
        {!matrix.entities.length && <li className="p-4 text-sm">No topic entities added yet.</li>}
        {matrix.entities.map((row) => (
          <li key={row.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
            <span><strong>{row.entity}</strong> · {row.category} · {names[row.angle]}</span>
            <span className="text-xs text-[var(--text-muted)]">{row.used_at ? 'Used · ' + row.article_code : 'Open'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function PipelinePage({ categories = [], automationStatus, onStartAutomation, onStopAutomation, onTriggerSingle, onRequest, toggling }) {
  const [tab, setTab] = useState('live');
  const [overview, setOverview] = useState(null);
  const [section, setSection] = useState(null);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const isOverview = ['live', 'schedule', 'dedup'].includes(tab);
  useEffect(() => {
    if (!isOverview) return;
    const controller = new AbortController();
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      onRequest('overview', { signal: controller.signal }).then((data) => {
        if (!controller.signal.aborted) { setOverview(data); setError(''); setLoading(false); }
      }).catch((failure) => {
        if (!controller.signal.aborted) { setError(failure.message); setLoading(false); }
      });
    };
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [isOverview, onRequest, revision]);

  useEffect(() => {
    if (isOverview) return;
    const controller = new AbortController();
    const endpoint = tab === 'matrix' ? 'topics' : tab === 'runs' ? 'runs?' + new URLSearchParams({ q: query, offset }) : tab;
    const loadSection = () => {
      onRequest(endpoint, { signal: controller.signal }).then((data) => {
        if (!controller.signal.aborted) { setSection(data); setLoading(false); }
      }).catch((failure) => {
        if (!controller.signal.aborted) { setError(failure.message); setLoading(false); }
      });
    };
    const timer = setTimeout(loadSection, tab === 'runs' ? 220 : 0);
    const poll = tab === 'runs'
      ? setInterval(() => { if (document.visibilityState === 'visible') loadSection(); }, 15000)
      : null;
    return () => { clearTimeout(timer); if (poll) clearInterval(poll); controller.abort(); };
  }, [tab, isOverview, offset, query, revision, onRequest]);

  const showTab = (next) => {
    if (tab === next) return;
    setTab(next);
    setError('');
    setSection(null);
    setLoading(!['live', 'schedule', 'dedup'].includes(next) || !overview);
  };

  const mutate = async (path, method, body) => {
    setBusy(true);
    setError('');
    try {
      await onRequest(path, { method, body });
      setRevision((value) => value + 1);
      return true;
    } catch (failure) {
      setError(failure.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const act = async (action) => {
    if (await action()) setRevision((value) => value + 1);
  };

  const scheduler = isOverview ? overview?.scheduler ?? automationStatus : automationStatus ?? overview?.scheduler;
  const running = Boolean(scheduler?.is_running);
  const stageNames = Object.fromEntries((overview?.stages ?? []).map(({ id, label }) => [id, label]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#C9A227] pb-2">
        <div>
          <h1 className="font-editorial text-2xl font-bold">Pipeline</h1>
          <p className="text-xs text-[var(--text-muted)]">{scheduler ? (running ? 'Engine running' : 'Engine paused') : 'Engine status unavailable'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={toggling} onClick={() => act(onTriggerSingle)}><RefreshCw className={'h-4 w-4 ' + (toggling ? 'animate-spin' : '')} /> Run once</button>
          <button type="button" className={primary} disabled={toggling || !scheduler} onClick={() => act(running ? onStopAutomation : onStartAutomation)}>
            {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{running ? 'Pause engine' : 'Resume engine'}
          </button>
        </div>
      </div>

      <nav aria-label="Pipeline views" className="flex flex-wrap gap-2">
        {TABS.map(([id, label]) => <button type="button" key={id} aria-pressed={tab === id} className={tab === id ? primary : button} onClick={() => showTab(id)}>{label}</button>)}
      </nav>
      {error && <p role="alert" className="vd-card p-3 text-sm">{error}</p>}
      {tab === 'runs' && (
        <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); setRevision((value) => value + 1); }}>
          <input type="search" aria-label="Search pipeline runs" maxLength={120} placeholder="Search topic, stage, status, or error" className={field + ' min-w-56 flex-1'}
            value={query} onChange={(event) => { setQuery(event.target.value); setOffset(0); }} />
          <button type="submit" className={button}>Refresh</button>
        </form>
      )}
      {loading && <BrandLoader label="Loading pipeline…" className="py-8" />}
      {tab === 'live' && overview && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {overview.stages.map(({ id, label, active }) => (
              <div key={id} className="vd-card p-3 text-sm"><h2>{label}</h2><p className="text-xl font-bold tabular-nums">{active}</p></div>
            ))}
          </div>
          <RunTable runs={overview.active} stages={stageNames} />
        </>
      )}
      {tab === 'runs' && section && (
        <>
          <RunTable runs={section.runs} stages={stageNames} />
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{section.total} matching runs</span>
            <div className="flex gap-2">
              <button type="button" className={button} disabled={!offset} onClick={() => setOffset((value) => Math.max(0, value - PAGE_SIZE))}>Previous</button>
              <button type="button" className={button} disabled={offset + PAGE_SIZE >= section.total} onClick={() => setOffset((value) => value + PAGE_SIZE)}>Next</button>
            </div>
          </div>
        </>
      )}
      {tab === 'sources' && section && <SourcePanel rows={section} categories={categories} busy={busy} mutate={mutate} />}
      {tab === 'matrix' && section && <TopicPanel matrix={section} categories={categories} busy={busy} mutate={mutate} />}
      {tab === 'schedule' && overview && (
        <div className="space-y-4">
          <div className="vd-card grid gap-3 p-4 text-sm sm:grid-cols-3">
            <div><p className="font-semibold">Daily target (IST)</p><p>{scheduler.daily_published} / {scheduler.daily_limit}</p></div>
            <div><p className="font-semibold">Catch-up status</p><p>{overview.schedule.catch_up} · {overview.schedule.behind} behind pace</p></div>
            <div><p className="font-semibold">Cadence</p><p>{scheduler.cadence_mode === 'daytime' ? 'Daytime weighted' : 'Even'} · {scheduler.effective_interval_seconds ?? scheduler.interval_seconds} seconds now</p></div>
          </div>
          <details className="vd-card p-4" open>
            <summary className="cursor-pointer text-sm font-semibold">Today's estimated remaining slots ({overview.schedule.upcoming.length})</summary>
            <ul className="mt-3 grid max-h-48 grid-cols-2 gap-2 overflow-y-auto text-xs sm:grid-cols-3 lg:grid-cols-5">
              {overview.schedule.upcoming.map((slot) => <li key={slot}>{formatIstDate(slot)}</li>)}
            </ul>
          </details>
          <h2 className="font-editorial font-bold">Today's scheduled runs</h2>
          <RunTable runs={overview.schedule.runs} stages={stageNames} />
        </div>
      )}
      {tab === 'dedup' && overview && (
        <section className="space-y-3">
          <h2 className="font-editorial font-bold">De-duplication events (24h)</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Object.entries(DEDUP_LABELS).map(([key, label]) => (
              <div key={key} className="vd-card p-4"><h3 className="text-sm">{label}</h3><p className="text-xl font-bold tabular-nums">{overview.dedup[key]}</p></div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
