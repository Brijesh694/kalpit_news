import React, { useState } from 'react';
import { Globe, CheckCircle2, Clock, ExternalLink, Mail, Plus, RefreshCw, XCircle } from 'lucide-react';

const STATUS_STYLE = {
  sent: { bg: 'rgba(22,163,74,0.12)', color: '#15803d', icon: CheckCircle2, label: 'Sent' },
  pending: { bg: 'rgba(201,162,39,0.14)', color: '#9a740e', icon: Clock, label: 'Pending' },
  rejected: { bg: 'rgba(122,31,43,0.12)', color: '#7A1F2B', icon: XCircle, label: 'Rejected' },
};

export default function SourceRequestsPage({ inbox, items, articles, canResolve, onCreate, onRefresh, onResolve, onAdd }) {
  const [selectedId, setSelectedId] = useState(null);
  const selected = inbox.find(row => row.id === selectedId);
  const [filter, setFilter] = useState('All');
  const requests = inbox.filter(row => filter === 'All' || row.status === filter);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);

  const [articleId, setArticleId] = useState('');
  const [requesterName, setRequesterName] = useState('');
  const [requesterEmail, setRequesterEmail] = useState('');
  const [url, setUrl] = useState('');
  const [notes, setNotes] = useState('');


  function openRequest(row) {
    setSelectedId(row.id);
    setEmailSubject(row.email_template?.subject || '');
    setEmailBody(row.email_template?.message || '');
    setRejectReason('');
  }

  async function run(task) {
    setBusy(true);
    try {
      await task();
    } finally {
      setBusy(false);
    }
  }

  function handleCreate(event) {
    event.preventDefault();
    run(async () => {
      const item = await onCreate({ article_code: articleId, requester_name: requesterName, email: requesterEmail, url, notes });
      if (!item) return;
      setArticleId('');
      setRequesterName('');
      setRequesterEmail('');
      setUrl('');
      setNotes('');
      setFilter('All');
      openRequest(item);
    });
  }

  function resolve(action, body) {
    run(async () => {
      if (await onResolve(selected.id, action, body)) setSelectedId(null);
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Source Requests Inbox</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Inspect article research sources, send sources by email (Owner/Editor), or reject with reason.
          </p>
        </div>
        <button
          type="button"
          disabled={busy} onClick={() => run(onRefresh)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer"
          style={{ background: "var(--vd-surface)", borderColor: 'var(--vd-border)', color: 'var(--text-primary)' }}
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {canResolve && <form onSubmit={handleCreate} className="vd-card p-5 space-y-3.5 h-fit">
          <h2 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
            <Plus size={16} style={{ color: 'var(--request-accent)' }} /> Log Source Request
          </h2>
          <div>
            <select aria-label="Linked article"
              value={articleId}
              onChange={(e) => setArticleId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border text-xs outline-none"
              style={{ background: 'var(--input-bg)', borderColor: 'var(--vd-border)', color: 'var(--text-primary)' }}
            >
              <option value="">Select article (optional)</option>
              {articles.filter(a => a.article_code).map((a) => (
                <option key={a.id} value={a.article_code}>{a.title?.slice(0, 70)}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              maxLength={160} value={requesterName}
              onChange={(e) => setRequesterName(e.target.value)}
              placeholder="Requester name"
              className="w-full px-3 py-2 rounded-lg border text-xs outline-none"
              style={{ background: 'var(--input-bg)', borderColor: 'var(--vd-border)', color: 'var(--text-primary)' }}
            />
            <input
              type="email"
              required maxLength={320} value={requesterEmail}
              onChange={(e) => setRequesterEmail(e.target.value)}
              placeholder="Requester email"
              className="w-full px-3 py-2 rounded-lg border text-xs outline-none"
              style={{ background: 'var(--input-bg)', borderColor: 'var(--vd-border)', color: 'var(--text-primary)' }}
            />
          </div>
          <input
            type="url" maxLength={2048}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Article or source URL"
            className="w-full px-3 py-2 rounded-lg border text-xs outline-none"
            style={{ background: 'var(--input-bg)', borderColor: 'var(--vd-border)', color: 'var(--text-primary)' }}
          />
          <textarea
            rows={3}
            maxLength={4000} value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Request details..."
            className="w-full px-3 py-2 rounded-lg border text-xs outline-none resize-none"
            style={{ background: 'var(--input-bg)', borderColor: 'var(--vd-border)', color: 'var(--text-primary)' }}
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-lg text-xs font-bold cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ background: '#0e7b79', color: 'white' }}
          >
            Add to Inbox
          </button>
        </form>}

        <div className={canResolve ? 'lg:col-span-2 space-y-4' : 'lg:col-span-3 space-y-4'}>
          <div className="vd-card overflow-hidden">
            {inbox.length > 0 && <label className="flex items-center justify-end gap-2 p-3 text-xs">Status
              <select disabled={busy} className="rounded border border-[var(--divider)] bg-[var(--input-bg)] p-2" value={filter}
                onChange={e => { setFilter(e.target.value); setSelectedId(null); }}>
                {['All', 'Pending', 'Sent', 'Rejected'].map(status => <option key={status}>{status}</option>)}
              </select>
            </label>}
            {requests.length === 0 ? (
              <p className="p-6 text-xs" style={{ color: 'var(--text-muted)' }}>{inbox.length ? 'No matching requests.' : 'No source requests in the inbox yet.'}</p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--vd-border)' }}>
                {requests.map((r) => {
                  const st = STATUS_STYLE[r.status.toLowerCase()] || STATUS_STYLE.pending;
                  const StIcon = st.icon;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={busy} onClick={() => openRequest(r)}
                      className="w-full text-left p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-black/5 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                          {r.article_title || r.url || `Request #${r.id}`}
                        </p>
                        <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                          {r.requester_name || 'Reader'} {r.email ? `(${r.email})` : ''} · {r.notes || 'Source verification'}
                        </p>
                      </div>
                      <span
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0"
                        style={{ background: st.bg, color: st.color }}
                      >
                        <StIcon size={12} /> {st.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {selected && (
            <div className="vd-card p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--vd-border)' }}>
              <div>
                  <h3 className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                    {selected.article_title || selected.url || `Request #${selected.id}`}
                  </h3>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    From: {selected.requester_name || 'Reader'} ({selected.email || 'No email'})
                  </p>
                </div>
                <button type="button" onClick={() => setSelectedId(null)} className="text-xs font-semibold cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                  Close
                </button>
              </div>

                {selected.article_slug && <a className="text-sm underline" href={`/news/${encodeURIComponent(selected.article_slug)}`} target="_blank" rel="noopener noreferrer">View article</a>}
              {selected.url && <p className="break-all text-sm">{selected.url}</p>}
              {selected.notes && <p className="whitespace-pre-wrap break-words text-sm">{selected.notes}</p>}
              {selected.rejection_reason && <p>Rejected: {selected.rejection_reason}</p>}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--request-accent)' }}>
                  Stored Article Sources
                </p>
                {(selected.sources || []).length > 0 ? (
                  <div className="space-y-1.5">
                    {selected.sources.map((s, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-lg border" style={{ borderColor: 'var(--vd-border)' }}>
                        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{s.label}:</span>
                        <span className="truncate flex-1" style={{ color: 'var(--text-muted)' }}>{s.url}</span>
                        {String(s.url).startsWith('http') && (
                          <a href={s.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--request-accent)' }}>
                            <ExternalLink size={13} />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No stored citations are available for this request.</p>
                )}
              </div>

              {canResolve && selected.status === 'Pending' && <>
              {selected.email_template && (
              <div className="space-y-2.5 pt-2">
                <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Send Sources by Email (Owner / Editor)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="email"
                    readOnly value={selected.email}
                    placeholder="Recipient email"
                    className="w-full px-3 py-2 rounded-lg border text-xs outline-none"
                    style={{ background: 'var(--input-bg)', borderColor: 'var(--vd-border)', color: 'var(--text-primary)' }}
                  />
                  <input
                    type="text"
                    maxLength={250} value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    placeholder="Email subject"
                    className="w-full px-3 py-2 rounded-lg border text-xs outline-none"
                    style={{ background: 'var(--input-bg)', borderColor: 'var(--vd-border)', color: 'var(--text-primary)' }}
                  />
                </div>
                <textarea
                  rows={5}
                  maxLength={12000} value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border text-xs outline-none"
                  style={{ background: 'var(--input-bg)', borderColor: 'var(--vd-border)', color: 'var(--text-primary)' }}
                />
                {!selected.email_delivery_available && <p className="text-xs">Configure SMTP to enable sending.</p>}
                <button
                  type="button"
                  disabled={busy || !selected.email_delivery_available || !emailSubject.trim() || !emailBody.trim()}
                  onClick={() => resolve('send', { subject: emailSubject, message: emailBody })}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer"
                  style={{ background: '#0e7b79', color: 'white' }}
                >
                  <Mail size={14} style={{ color: 'var(--request-accent)' }} /> Send Sources by Email
                </button>
              </div>

              )}
              <div className="border-t pt-4 space-y-2" style={{ borderColor: 'var(--vd-border)' }}>
                <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#7A1F2B' }}>
                  Or Reject with Reason
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={1000} value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Reason for rejecting request..."
                    className="flex-1 px-3 py-2 rounded-lg border text-xs outline-none"
                    style={{ background: 'var(--input-bg)', borderColor: 'var(--vd-border)', color: 'var(--text-primary)' }}
                  />
                  <button
                    type="button"
                    disabled={busy || !rejectReason.trim()}
                    onClick={() => resolve('reject', { reason: rejectReason.trim() })}
                    className="px-4 py-2 rounded-lg text-xs font-bold text-white cursor-pointer"
                    style={{ background: '#7A1F2B' }}
                  >
                    Reject
                  </button>
                </div>
              </div>
              </>}
            </div>
          )}
        </div>
      </div>
      <dialog id="feed-suggestions" aria-label="Feed Suggestions" className="m-auto w-full max-w-lg rounded-xl bg-[var(--vd-surface)] text-[var(--text-primary)] p-5 backdrop:bg-black/40">
        <form method="dialog" className="mb-4 flex justify-between">
          <h2 className="font-bold">Feed Suggestions</h2>
          <button className="cursor-pointer text-sm">Close</button>
        </form>
        <FeedSuggestions items={items} onAdd={onAdd} />
      </dialog>
    </div>
  );
}

function FeedSuggestions({ items, onAdd }) {
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const add = async (e) => {
    e.preventDefault();
    if (!url.trim() || saving) return;
    setSaving(true);
    try {
      if (await onAdd(url.trim())) setUrl('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <form onSubmit={add} className="flex gap-2">
        <input aria-label="Source URL" type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." className="min-w-0 flex-1 h-10 px-3 rounded-[8px] border border-[var(--divider)] bg-[var(--input-bg)] text-xs" />
        <button type="submit" disabled={saving} className="h-10 px-4 rounded-[8px] bg-[#14213D] text-white text-xs font-bold cursor-pointer disabled:opacity-60">{saving ? 'Saving…' : 'Request Source'}</button>
      </form>
      <div className="vd-card divide-y divide-[var(--divider)] text-xs">
        {items.length === 0 && <p className="p-4">No feed suggestions yet.</p>}
        {items.map((it) => (
          <div key={it.id} className="p-4 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <p className="break-all">{it.url}</p>
            </div>
            <span className="px-2 py-0.5 rounded bg-[#14213D]/10 text-[#14213D] font-bold">{it.status}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
