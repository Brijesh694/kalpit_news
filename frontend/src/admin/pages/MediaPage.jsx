import React, { useMemo, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { readImageFile } from '../../utils/readImageFile';

const LICENCES = ['Pixabay', 'Pexels', 'AI', 'Own', 'Unsplash', 'Wikimedia', 'Other'];
const button = 'rounded-lg border border-[var(--divider)] px-3 py-2 text-xs font-semibold disabled:opacity-50';
const field = 'block w-full rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] p-2 text-sm';

function mediaLicence(article) {
  const url = article.primary_image_url;
  const attribution = (article.image_attribution || '').toLowerCase();
  if (article.is_ai_image || attribution.startsWith('ai-generated')) return 'AI';
  if (attribution.includes('editorial upload') || url.startsWith('/api/v1/article-images/')) return 'Own';

  let hostname = '';
  try { hostname = new URL(url).hostname.toLowerCase(); } catch {}
  const hosts = { Pixabay: 'pixabay.com', Pexels: 'pexels.com', Unsplash: 'unsplash.com', Wikimedia: 'wikimedia.org' };
  return LICENCES.find((licence) => hosts[licence] && (
    attribution.includes(licence.toLowerCase()) || hostname === hosts[licence] || hostname.endsWith('.' + hosts[licence])
  )) || 'Other';
}

function MediaEditor({ asset, mode, error, onSave, onClose }) {
  const [saving, setSaving] = useState(false);
  const [validation, setValidation] = useState('');
  const replace = mode === 'replace';
  const title = replace ? 'Replace Image File' : 'Edit Alt Text';

  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setValidation('');
    try {
      const payload = { expected_url: asset.url, alt_text: form.get('alt_text').trim() };
      if (replace) payload.data = await readImageFile(form.get('file'));
      if (await onSave(asset.article.id, mode, payload)) onClose();
    } catch (failure) {
      setValidation(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4">
      <form role="dialog" aria-modal="true" aria-labelledby="media-editor-title" onSubmit={submit}
        className="vd-card max-h-[90dvh] w-full max-w-lg space-y-4 overflow-auto p-5">
        <h2 id="media-editor-title" className="font-editorial text-xl font-bold">{title}</h2>
        <p className="text-sm text-[var(--text-muted)]">
          Changes apply to all {asset.usages.length} {asset.usages.length === 1 ? 'article' : 'articles'} using this image.
        </p>
        <img src={asset.url} alt={asset.article.image_alt_text || asset.article.title} className="max-h-44 w-full rounded-lg bg-slate-900/10 object-contain" />
        {replace && (
          <label className="block space-y-1 text-sm">
            <span>New PNG, JPEG, or WebP file (up to 5 MB)</span>
            <input name="file" type="file" required accept="image/png,image/jpeg,image/webp" className={field} />
          </label>
        )}
        <label className="block space-y-1 text-sm">
          <span>Alt text</span>
          <textarea name="alt_text" maxLength={300} rows={3} defaultValue={replace ? '' : asset.article.image_alt_text || ''} className={field} />
          <span className="block text-xs text-[var(--text-muted)]">Leave blank to use each article's title.</span>
        </label>
        {(validation || error) && <p role="alert" className="text-sm">{validation || error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={saving} className={button} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={saving} className={button + ' bg-[#14213D] text-[#C9A227]'}>
            {saving ? 'Saving…' : replace ? 'Replace file' : 'Save alt text'}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function MediaPage({ articles = [], onSave, error }) {
  const [licence, setLicence] = useState('');
  const [editor, setEditor] = useState(null);
  const assets = useMemo(() => {
    const byUrl = new Map();
    for (const article of articles) {
      const url = article.primary_image_url;
      if (!url) continue;
      if (!byUrl.has(url)) byUrl.set(url, { url, article, licence: mediaLicence(article), usages: [] });
      byUrl.get(url).usages.push(article);
    }
    return [...byUrl.values()];
  }, [articles]);
  const visible = licence ? assets.filter((asset) => asset.licence === licence) : assets;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-[#C9A227] pb-2">
        <div>
          <h1 className="font-editorial text-2xl font-bold">Media Library</h1>
          <p className="text-xs text-[var(--text-muted)]">{visible.length} {visible.length === 1 ? 'image' : 'images'}</p>
        </div>
        <label className="space-y-1 text-xs">
          <span>Licence type</span>
          <select value={licence} onChange={(event) => setLicence(event.target.value)} className={field}>
            <option value="">All licence types</option>
            {LICENCES.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>

      {visible.length ? (
        <div aria-label="Media library" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((asset) => (
            <section key={asset.url} className="vd-card overflow-hidden">
              <div className="aspect-[16/10] overflow-hidden bg-slate-900/10">
                <img src={asset.url} alt={asset.article.image_alt_text || asset.article.title} loading="lazy" className="h-full w-full object-contain" />
              </div>
              <div className="space-y-3 p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-lg border border-[var(--divider)] px-2 py-1 text-xs font-semibold">{asset.licence}</span>
                  <span className="text-xs text-[var(--text-muted)]">Used by {asset.usages.length} {asset.usages.length === 1 ? 'article' : 'articles'}</span>
                </div>
                <p className="line-clamp-2">{asset.article.image_alt_text || 'Alt text uses the article title.'}</p>
                {asset.article.image_attribution && <p className="text-xs text-[var(--text-muted)]">{asset.article.image_attribution}</p>}
                <details className="text-xs">
                  <summary className="cursor-pointer font-semibold">View article usage</summary>
                  <ul className="mt-2 max-h-36 space-y-1 overflow-auto">
                    {asset.usages.map((article) => (
                      <li key={article.id}>{article.article_code} · {article.title}</li>
                    ))}
                  </ul>
                </details>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={button} onClick={() => setEditor({ asset, mode: 'alt' })}>Edit alt text</button>
                  <button type="button" className={button} onClick={() => setEditor({ asset, mode: 'replace' })}>Replace file</button>
                </div>
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="vd-card p-10 text-center">
          <ImageIcon size={28} className="mx-auto mb-2 text-[var(--text-muted)] opacity-40" />
          <p className="text-sm font-semibold">{licence ? 'No images match this licence type.' : 'No media images available.'}</p>
        </div>
      )}
      {editor && <MediaEditor {...editor} error={error} onSave={onSave} onClose={() => setEditor(null)} />}
    </div>
  );
}
