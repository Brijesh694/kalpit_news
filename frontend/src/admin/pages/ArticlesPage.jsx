import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Archive,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Pencil,
  Pin,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatDuration, formatIstDate } from '../../utils/formatters';
import ArticleActionDialog from './ArticleActionDialog';

const TABS = [
  { id: 'PUBLISHED', label: 'Published' },
  { id: 'READY', label: 'Ready' },
  { id: 'DRAFT', label: 'Drafts' },
  { id: 'IN_REVIEW', label: 'Held' },
  { id: 'REJECTED', label: 'Rejected' },
  { id: 'ARCHIVED', label: 'Archived' },
  { id: 'ENGAGEMENT', label: 'Likes & Shares' },
  { id: 'COMMENTS', label: 'Comments' },
];

const PAGE_SIZE = 100;

export default function ArticlesPage({
  error,
  articles = [],
  categories = [],
  comments = [],
  onPreviewArticle,
  onPublishArticle,
  onBatchPublish,
  onToggleStatus,
  onDeleteArticle,
  onEditArticle,
  onBulkEdit,
  onBulkImages,
  onToggleCommentVisibility,
  onDeleteComment,
  onRefresh,
}) {
  const [tab, setTab] = useState('PUBLISHED');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [minQuality, setMinQuality] = useState('');
  const [maxQuality, setMaxQuality] = useState('');
  const [language, setLanguage] = useState('');
  const [aiImage, setAiImage] = useState('');
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(new Set());
  const [notice, setNotice] = useState('');

  const engagedArticles = useMemo(
    () =>
      articles
        .filter((a) => Number(a.likes_count || 0) > 0 || Number(a.shares_count || 0) > 0)
        .sort(
          (a, b) =>
            Number(b.status === 'PUBLISHED') - Number(a.status === 'PUBLISHED') ||
            (Number(b.likes_count || 0) + Number(b.shares_count || 0)) -
              (Number(a.likes_count || 0) + Number(a.shares_count || 0)),
        ),
    [articles],
  );

  const filtered = useMemo(() => {
    if (tab === 'COMMENTS' || tab === 'ENGAGEMENT') return [];
    const q = search.trim().toLowerCase();
    return articles.filter((a) => {
      if (a.status !== tab) return false;
      if (catFilter && a.category !== catFilter) return false;
      if (dateFilter) {
        const raw = a.published_at || a.created_at;
        if (!raw) return false;
        const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(raw));
        if (ymd !== dateFilter) return false;
      }
      if (language && (a.language || 'en') !== language) return false;
      if (aiImage && Boolean(a.is_ai_image) !== (aiImage === 'yes')) return false;
      if ((minQuality || maxQuality) && a.quality_score == null) return false;
      if (minQuality && a.quality_score < Number(minQuality)) return false;
      if (maxQuality && a.quality_score > Number(maxQuality)) return false;
      if (!q) return true;
      return `${a.title} ${a.slug} ${a.article_code || ''}`.toLowerCase().includes(q);
    });
  }, [articles, tab, search, catFilter, dateFilter, minQuality, maxQuality, language, aiImage]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const languages = [...new Set(articles.map((article) => article.language || 'en'))].sort();
  const selectedIds = [...selected];

  const completeBulk = async (perform) => {
    setBulkBusy(true);
    try {
      const success = await perform();
      if (success) setSelected(new Set());
      return success;
    } finally {
      setBulkBusy(false);
    }
  };

  const runRowAction = async (article, action) => {
    setRowBusy(article.id);
    try {
      await onEditArticle(article.id, action);
    } finally {
      setRowBusy(null);
    }
  };

  const saveDialog = (values) => {
    const { action, article } = dialog;
    if (action === 'bulkArchive') return completeBulk(() => onBulkEdit(selectedIds, 'archive', values));
    if (action === 'archive') return onToggleStatus(article.id, 'ARCHIVED', values.reason);
    if (action === 'delete') return onDeleteArticle(article.id, values.reason);
    return onEditArticle(article.id, action === 'edit' ? '' : 'image', values);
  };

  const totalLikes = useMemo(() => articles.reduce((s, a) => s + Number(a.likes_count || 0), 0), [articles]);
  const totalShares = useMemo(() => articles.reduce((s, a) => s + Number(a.shares_count || 0), 0), [articles]);

  const notify = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3000);
  };

  return (
    <div className="space-y-5">
      {dialog && (
        <ArticleActionDialog action={dialog.action} article={dialog.article} categories={categories}
          error={error} onClose={() => setDialog(null)} onSave={saveDialog} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b-2 border-[#C9A227]">
        <div>
          <span className="vd-label-sc block">Editorial Desk</span>
          <h1 className="font-editorial text-2xl font-bold">Articles &amp; Moderation (100/page)</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-h-10 rounded-[8px] border border-[var(--divider)] bg-[var(--vd-surface)] px-3.5 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold tabular-nums">
            <span>Total Likes: <strong className="text-[#7A1F2B] admin-dark:text-rose-400">{totalLikes}</strong></span>
            <span className="opacity-40">|</span>
            <span>Total Shares: <strong className="text-[#C9A227]">{totalShares}</strong></span>
            <span className="opacity-40">|</span>
            <span>Comments: <strong>{comments.length}</strong></span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex h-10 items-center gap-2 rounded-[8px] border border-[var(--divider)] bg-[var(--vd-surface)] px-4 text-xs font-semibold cursor-pointer hover:border-[#C9A227]"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#C9A227]" /> Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div role="status" className="rounded-[8px] border border-[#C9A227] bg-[#C9A227]/12 px-4 py-2.5 text-xs font-semibold">
          {notice}
        </div>
      )}

      {/* Status + Engagement + Comments Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[var(--divider)] pb-3">
        {TABS.map((t) => {
          const count = t.id === 'COMMENTS'
            ? comments.length
            : t.id === 'ENGAGEMENT'
              ? engagedArticles.length
              : articles.filter((a) => a.status === t.id).length;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setPage(1);
                setSelected(new Set());
              }}
              className={`h-10 cursor-pointer rounded-[8px] px-4 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#14213D] text-[#C9A227] border border-[#C9A227]'
                  : 'bg-[var(--vd-surface)] border border-[var(--divider)] hover:border-[#C9A227]'
              }`}
            >
              {t.label} ({count})
            </button>
          );
        })}
      </div>

      {tab === 'ENGAGEMENT' ? (
        <div className="vd-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[var(--divider)] text-left text-[var(--text-muted)]">
                <th className="p-3">#</th>
                <th className="p-3">Title</th>
                <th className="p-3">Code</th>
                <th className="p-3">Category</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Likes</th>
                <th className="p-3 text-right">Shares</th>
                <th className="p-3 text-right">Readers</th>
                <th className="p-3 text-right">Views</th>
                <th className="p-3">Published (IST)</th>
                <th className="p-3 text-right">Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--divider)]">
              {engagedArticles.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-8 text-center text-[var(--text-muted)]">No articles have likes or shares yet.</td>
                </tr>
              ) : (
                engagedArticles.map((a, idx) => (
                  <tr key={a.id} className="hover:bg-[#C9A227]/5">
                    <td className="p-3 font-bold tabular-nums text-[#C9A227]">#{idx + 1}</td>
                    <td className="p-3 max-w-[320px] font-semibold truncate">{a.title}</td>
                    <td className="p-3 font-mono text-[var(--text-muted)]">{a.article_code}</td>
                    <td className="p-3">{a.category}</td>
                    <td className="p-3">
                      <span className="rounded-[4px] bg-[#14213D] text-[#C9A227] px-2 py-0.5 text-[11px] font-semibold">
                        {a.status}
                      </span>
                    </td>
                    <td className="p-3 text-right font-bold tabular-nums text-[#7A1F2B] admin-dark:text-rose-400">
                      {(a.likes_count ?? 0).toLocaleString()}
                    </td>
                    <td className="p-3 text-right font-bold tabular-nums text-[#C9A227]">
                      {(a.shares_count ?? 0).toLocaleString()}
                    </td>
                    <td className="p-3 text-right tabular-nums">{(a.readers_count ?? 0).toLocaleString()}</td>
                    <td className="p-3 text-right tabular-nums">{(a.views_count ?? 0).toLocaleString()}</td>
                    <td className="p-3 text-[var(--text-muted)]">{a.published_at ? formatIstDate(a.published_at) : '—'}</td>
                    <td className="p-3 text-right">
                      <button type="button" title="Preview" onClick={() => onPreviewArticle?.(a)} className="p-1.5 rounded-[8px] hover:bg-[#C9A227]/15 cursor-pointer">
                        <Eye className="w-4 h-4 text-[#C9A227]" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : tab === 'COMMENTS' ? (
        <div className="vd-card divide-y divide-[var(--divider)]">
          {comments.length === 0 ? (
            <p className="p-8 text-center text-xs text-[var(--text-muted)]">No reader comments yet.</p>
          ) : (
            comments.map((cm) => (
              <div key={cm.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-1 max-w-2xl">
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{cm.author_name || 'Reader'}</span>
                    <span className={`px-2 py-0.5 rounded-[4px] text-[10px] font-semibold ${cm.is_hidden ? 'bg-[#7A1F2B]/15 text-[#7A1F2B] admin-dark:text-rose-300' : 'bg-emerald-500/15 text-emerald-700 admin-dark:text-emerald-300'}`}>
                      {cm.is_hidden ? 'Hidden' : 'Visible'}
                    </span>
                  </div>
                  <p className="text-[var(--text-secondary)]">{cm.content}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleCommentVisibility?.(cm.id, !cm.is_hidden)}
                    className="h-9 rounded-[8px] border border-[var(--divider)] px-3 font-semibold inline-flex items-center gap-1 cursor-pointer hover:border-[#C9A227]"
                  >
                    {cm.is_hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    {cm.is_hidden ? 'Show' : 'Hide'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteComment?.(cm.id)}
                    className="h-9 rounded-[8px] bg-[#7A1F2B]/15 text-[#7A1F2B] admin-dark:text-rose-300 px-3 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <>
          <div className="vd-card p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#C9A227] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search title, slug, or code…"
                className="h-10 w-full rounded-[8px] border border-[var(--divider)] bg-[var(--input-bg)] pl-9 pr-3 text-xs outline-none focus:border-[#C9A227]"
              />
            </div>

            <select aria-label="Filter by category" value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setPage(1); }} className="h-10 rounded-[8px] border border-[var(--divider)] bg-[var(--input-bg)] px-3 text-xs">
              <option value="">All Categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>

            <select aria-label="Filter by language" value={language} onChange={(event) => { setLanguage(event.target.value); setPage(1); }} className="h-10 rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-2 text-xs">
              <option value="">All Languages</option>
              {languages.map((code) => <option key={code}>{code}</option>)}
            </select>
            <input aria-label="Minimum quality" type="number" min="0" max="10" step="0.1" placeholder="Min quality" value={minQuality} onChange={(event) => { setMinQuality(event.target.value); setPage(1); }} className="h-10 w-24 rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-2 text-xs" />
            <input aria-label="Maximum quality" type="number" min="0" max="10" step="0.1" placeholder="Max quality" value={maxQuality} onChange={(event) => { setMaxQuality(event.target.value); setPage(1); }} className="h-10 w-24 rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-2 text-xs" />
            <select aria-label="Filter by AI image" value={aiImage} onChange={(event) => { setAiImage(event.target.value); setPage(1); }} className="h-10 rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-2 text-xs">
              <option value="">Any image</option><option value="yes">AI image: Yes</option><option value="no">AI image: No</option>
            </select>

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Filter articles by date"
                value={dateFilter}
                onChange={(e) => {
                  setDateFilter(e.target.value);
                  setPage(1);
                }}
                className="h-10 rounded-[8px] border border-[var(--divider)] bg-[var(--input-bg)] px-3 text-xs"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFilter('');
                    setPage(1);
                  }}
                  className="h-10 px-2.5 rounded-[8px] border border-[var(--divider)] text-xs font-semibold cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {tab === 'IN_REVIEW' && filtered.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#C9A227]/60 bg-[#C9A227]/10 px-4 py-2.5 text-xs">
              <span className="font-semibold">
                {filtered.length} held article(s) awaiting review
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {selected.size > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (await onBatchPublish?.(Array.from(selected))) setSelected(new Set());
                    }}
                    className="rounded-[8px] bg-[#14213D] text-[#C9A227] border border-[#C9A227] px-3.5 py-1.5 font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Publish Selected ({selected.size})
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    if (await onBatchPublish?.(filtered.map((a) => a.id))) setSelected(new Set());
                  }}
                  className="rounded-[8px] bg-[#C9A227] text-[#14213D] px-3.5 py-1.5 font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Publish All Held ({filtered.length})
                </button>
              </div>
            </div>
          )}

          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-[8px] border border-[#C9A227] bg-[#C9A227]/12 px-4 py-2.5 text-xs">
              <span className="font-bold">{selected.size} selected</span>
              {tab !== 'ARCHIVED' && <button type="button" disabled={bulkBusy} onClick={() => setDialog({ action: 'bulkArchive' })} className="rounded-lg border border-[var(--divider)] px-3 py-1.5">Archive selected</button>}
              <select aria-label="New category for selected articles" value={bulkCategory} onChange={(event) => setBulkCategory(event.target.value)} className="rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-3 py-1.5">
                <option value="">Choose category</option>
                {categories.map((category) => <option key={category}>{category}</option>)}
              </select>
              <button type="button" disabled={bulkBusy || !bulkCategory} onClick={() => completeBulk(() => onBulkEdit(selectedIds, 'category', { category: bulkCategory }))} className="rounded-lg border border-[var(--divider)] px-3 py-1.5 disabled:opacity-50">Change category</button>
              <button type="button" disabled={bulkBusy} onClick={() => completeBulk(() => onBulkImages(selectedIds))} className="rounded-lg border border-[var(--divider)] px-3 py-1.5 disabled:opacity-50">{bulkBusy ? 'Working…' : 'Re-run stock images'}</button>
              {(tab === 'IN_REVIEW' || tab === 'READY') && (
                <button
                  type="button"
                  onClick={async () => {
                    if (await onBatchPublish?.(Array.from(selected))) setSelected(new Set());
                  }}
                  className="rounded-[8px] bg-[#C9A227] text-[#14213D] px-3 py-1.5 font-bold cursor-pointer inline-flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Publish selected
                </button>
              )}
            </div>
          )}

          <div className="vd-card overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--divider)] text-left text-[var(--text-muted)]">
                  <th className="p-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={visible.length > 0 && visible.every((a) => selected.has(a.id))}
                      onChange={(e) => setSelected(e.target.checked ? new Set(visible.map((a) => a.id)) : new Set())}
                    />
                  </th>
                  <th className="p-3">Title</th>
                  <th className="p-3">Code</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Quality</th>
                  <th className="p-3 text-right">Words</th>
                  <th className="p-3 text-right">Readers</th>
                  <th className="p-3 text-right">Views</th>
                  <th className="p-3 text-right">Likes</th>
                  <th className="p-3 text-right">Shares</th>
                  <th className="p-3 text-right">Read time</th>
                  <th className="p-3">Published (IST)</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider)]">
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="p-8 text-center text-[var(--text-muted)]">No articles match these filters.</td>
                  </tr>
                ) : (
                  visible.map((a) => {
                    const flags = tab === 'IN_REVIEW' ? ['Editorial review'] : [];
                    return (
                      <tr key={a.id} className="hover:bg-[#C9A227]/5">
                        <td className="p-3">
                          <input
                            type="checkbox"
                            checked={selected.has(a.id)}
                            onChange={() => {
                              const next = new Set(selected);
                              if (next.has(a.id)) next.delete(a.id);
                              else next.add(a.id);
                              setSelected(next);
                            }}
                          />
                        </td>
                        <td className="p-3 max-w-[300px]">
                          <p className="font-semibold truncate">{a.title}</p>
                          {flags.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {flags.map((f) => (
                                <span key={f} className="px-2 py-0.5 rounded-[4px] bg-[#7A1F2B] text-[#FBF8F1] text-[10px] font-bold">
                                  {f}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="p-3 font-mono text-[var(--text-muted)]">{a.article_code}</td>
                        <td className="p-3 truncate max-w-[160px]">{a.category}</td>
                        <td className="p-3">
                          <span title={a.removal_reason || undefined} className="rounded-[4px] bg-[#14213D] text-[#C9A227] px-2 py-0.5 text-[11px] font-semibold">
                            {a.status}
                          </span>
                        </td>
                        <td className="p-3 text-right font-semibold tabular-nums">{a.quality_score ?? '—'}</td>
                        <td className="p-3 text-right tabular-nums">{a.word_count?.toLocaleString() ?? '—'}</td>
                        <td className="p-3 text-right font-semibold tabular-nums">{(a.readers_count ?? 0).toLocaleString()}</td>
                        <td className="p-3 text-right tabular-nums">{(a.views_count ?? 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-semibold tabular-nums text-[#7A1F2B] admin-dark:text-rose-400">{(a.likes_count ?? 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-semibold tabular-nums text-[#C9A227]">{(a.shares_count ?? 0).toLocaleString()}</td>
                        <td className="p-3 text-right tabular-nums" title={a.total_read_seconds ? `Total: ${formatDuration(a.total_read_seconds)}` : undefined}>{formatDuration(a.avg_read_seconds)}</td>
                        <td className="p-3 text-[var(--text-muted)]">{a.published_at && !['IN_REVIEW', 'READY', 'DRAFT', 'REJECTED'].includes(a.status) ? formatIstDate(a.published_at) : '—'}</td>
                        <td className="p-3">
                          <div className="flex min-w-44 flex-wrap items-center justify-end gap-1">
                            <button type="button" title="Edit" aria-label="Edit" onClick={() => setDialog({ action: 'edit', article: a })} className="rounded-lg p-1.5 hover:bg-[#C9A227]/15"><Pencil className="h-4 w-4" /></button>
                            <button type="button" title="Preview" onClick={() => onPreviewArticle?.(a)} className="p-1.5 rounded-[8px] hover:bg-[#C9A227]/15 cursor-pointer">
                              <Eye className="w-4 h-4 text-[#C9A227]" />
                            </button>
                            <button type="button" title="Replace image" aria-label="Replace image" onClick={() => setDialog({ action: 'image', article: a })} className="rounded-lg p-1.5 hover:bg-[#C9A227]/15"><ImageIcon className="h-4 w-4" /></button>
                            <button type="button" title="Regenerate article" aria-label="Regenerate article" disabled={rowBusy != null} onClick={() => { if (window.confirm('Regenerate the article text? Its URL and code will stay the same.')) runRowAction(a, 'regenerate'); }} className="rounded-lg p-1.5 hover:bg-[#C9A227]/15 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${rowBusy === a.id ? 'animate-spin' : ''}`} /></button>
                            {a.status === 'PUBLISHED' && <button type="button" title={a.is_pinned ? 'Unpin from hero' : 'Pin to hero'} aria-label={a.is_pinned ? 'Unpin from hero' : 'Pin to hero'} disabled={rowBusy != null} onClick={() => runRowAction(a, 'pin')} className={`rounded-lg p-1.5 hover:bg-[#C9A227]/15 ${a.is_pinned ? 'text-[#C9A227]' : ''}`}><Pin className="h-4 w-4" /></button>}
                            {['IN_REVIEW', 'READY', 'DRAFT', 'ARCHIVED'].includes(tab) && (
                              <button type="button" onClick={() => onPublishArticle?.(a.id)} className="inline-flex items-center gap-1 rounded-[8px] bg-[#14213D] text-[#C9A227] px-2.5 py-1 text-[11px] font-bold cursor-pointer">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Publish
                              </button>
                            )}
                            {tab === 'IN_REVIEW' && (
                              <button type="button" onClick={() => onToggleStatus?.(a.id, 'REJECTED')} className="inline-flex items-center gap-1 rounded-[8px] bg-[#7A1F2B] text-[#FBF8F1] px-2.5 py-1 text-[11px] font-semibold cursor-pointer">
                                <XCircle className="w-3.5 h-3.5" /> Reject
                              </button>
                            )}
                            <button type="button" title="Quality report" onClick={() => notify(`Quality score: ${a.quality_score ?? 'N/A'}`)} className="p-1.5 rounded-[8px] hover:bg-[#C9A227]/15 cursor-pointer">
                              <ShieldAlert className="w-4 h-4" />
                            </button>
                            {a.source_url && /^https?:\/\//i.test(a.source_url) && <a href={a.source_url} target="_blank" rel="noopener noreferrer" className="px-1 text-[11px] underline">Source</a>}
                            {tab !== 'ARCHIVED' && <button type="button" title="Archive" aria-label="Archive" onClick={() => setDialog({ action: 'archive', article: a })} className="rounded-lg p-1.5 hover:bg-[#C9A227]/15"><Archive className="h-4 w-4" /></button>}
                            <button
                              type="button"
                              title="Delete"
                              aria-label="Delete"
                              onClick={() => setDialog({ action: 'delete', article: a })}
                              className="p-1.5 rounded-[8px] hover:bg-[#7A1F2B]/15 text-[#7A1F2B] admin-dark:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-muted)] tabular-nums">
                Showing {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} · Page {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={safePage <= 1} onClick={() => setPage((p) => p - 1)} className="h-9 px-3 rounded-[8px] border border-[var(--divider)] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer">
                  <ChevronLeft className="w-4 h-4" /> Prev
                </button>
                <button type="button" disabled={safePage >= totalPages} onClick={() => setPage((p) => p + 1)} className="h-9 px-3 rounded-[8px] border border-[var(--divider)] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer">
                  Next <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
