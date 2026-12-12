import React, { useState } from 'react';
import { readImageFile } from '../../utils/readImageFile';

const fieldClass = 'mt-1 w-full rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] p-2';
const actionLabels = { edit: 'Edit Article', image: 'Replace Image', archive: 'Archive Article', delete: 'Delete Article', bulkArchive: 'Archive Selected Articles' };

export default function ArticleActionDialog({ action, article, categories, onClose, onSave, error }) {
  const [mode, setMode] = useState('stock');
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState('');
  const edit = action === 'edit';
  const image = action === 'image';

  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setLocalError('');
    try {
      let values = Object.fromEntries(form);
      if (image) {
        values = { mode, prompt: form.get('prompt') || '' };
        if (mode === 'upload') values.data = await readImageFile(form.get('file'));
      }
      if (await onSave(values)) onClose();
    } catch (failure) {
      setLocalError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4">
      <form role="dialog" aria-modal="true" aria-labelledby="article-action-title" onSubmit={submit}
        className="vd-card max-h-[90dvh] w-full max-w-2xl space-y-4 overflow-y-auto p-5 text-sm">
        <h2 id="article-action-title" className="font-editorial text-xl font-bold">{actionLabels[action]}</h2>
        {article && <p className="text-xs text-[var(--text-muted)]">{article.article_code} · {article.title}</p>}
        {edit ? (
          <>
            <label className="block">Title<input name="title" required maxLength={300} defaultValue={article.title} className={fieldClass} /></label>
            <label className="block">Summary<textarea name="summary" maxLength={800} defaultValue={article.summary || ''} rows={2} className={fieldClass} /></label>
            <label className="block">Article body (Markdown)<textarea name="content" required maxLength={100000} defaultValue={article.content} rows={12} className={fieldClass} /></label>
            <div className="grid grid-cols-2 gap-3">
              <label>Category<select name="category" defaultValue={article.category} className={fieldClass}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
              <label>Language code<input name="language" required maxLength={12} defaultValue={article.language || 'en'} className={fieldClass} /></label>
            </div>
          </>
        ) : image ? (
          <>
            <label className="block">Image source<select value={mode} onChange={(event) => setMode(event.target.value)} className={fieldClass}>
              <option value="stock">New stock search</option><option value="upload">Upload image</option><option value="ai">Generate AI illustration</option>
            </select></label>
            {mode === 'upload' ? (
              <label className="block">PNG, JPEG, or WebP (up to 5 MB)<input key="upload" name="file" type="file" accept="image/png,image/jpeg,image/webp" required className={fieldClass} /></label>
            ) : (
              <label className="block">{mode === 'ai' ? 'Illustration prompt' : 'Stock search terms (optional)'}
                <textarea key={mode} name="prompt" rows={3} maxLength={1500} required={mode === 'ai'} placeholder={mode === 'stock' ? article.title : undefined} className={fieldClass} />
              </label>
            )}
          </>
        ) : (
          <label className="block">Reason<textarea name="reason" rows={3} required maxLength={1000} className={fieldClass} /></label>
        )}
        {(localError || error) && <p role="alert" className="text-sm">{localError || error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-[var(--divider)] px-4 py-2">Cancel</button>
          <button type="submit" disabled={saving} className="rounded-lg bg-[#14213D] px-4 py-2 font-semibold text-[#C9A227] disabled:opacity-50">{saving ? 'Saving…' : actionLabels[action]}</button>
        </div>
      </form>
    </div>
  );
}
