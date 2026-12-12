import React, { useEffect, useState } from 'react';
import { GripVertical } from 'lucide-react';

const field = 'rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-3 py-2 text-sm';
const button = 'rounded-lg border border-[var(--divider)] px-3 py-2 text-xs font-semibold disabled:opacity-50';
const primary = button + ' bg-[#14213D] text-[#C9A227]';

function CategoryEditor({ row, rows, busy, onSubmit, onCancel }) {
  const submit = (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    onSubmit({
      name: values.get('name'),
      parent_id: values.get('parent') ? Number(values.get('parent')) : null,
      seo_intro: values.get('intro'),
      show_in_menu: values.has('visible'),
      is_default: values.has('default'),
    });
  };
  return (
    <form onSubmit={submit} className="vd-card grid gap-3 p-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Name<input name="name" maxLength={80} required defaultValue={row?.name} className={field} /></label>
      <label className="grid gap-1 text-sm">Parent<select name="parent" defaultValue={row?.parent_id ?? ''} className={field}>
        <option value="">No parent</option>
        {rows.filter(({ id }) => id !== row?.id).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="grid gap-1 text-sm sm:col-span-2">SEO intro<textarea name="intro" rows={3} maxLength={2000} defaultValue={row?.seo_intro} className={field} /></label>
      <div className="flex flex-wrap items-center gap-4 text-sm sm:col-span-2">
        <label className="flex gap-2"><input name="visible" type="checkbox" defaultChecked={row?.show_in_menu ?? true} /> Show in menu</label>
        {row?.is_default ? <span>Default category</span> : <label className="flex gap-2"><input name="default" type="checkbox" /> Set as default</label>}
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <button disabled={busy} type="submit" className={primary}>{row ? 'Save category' : 'Add category'}</button>
        <button disabled={busy} type="button" className={button} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export default function CategoriesPage({ taxonomy, onChange }) {
  const { categories, tags } = taxonomy;
  const [form, setForm] = useState(null);
  const [removal, setRemoval] = useState(null);
  const [dragged, setDragged] = useState(null);
  const [busy, setBusy] = useState(false);
  const [shares, setShares] = useState({});
  const [tagSearch, setTagSearch] = useState('');
  const [tagName, setTagName] = useState('');
  const [editedTag, setEditedTag] = useState(null);

  useEffect(() => {
    setShares(Object.fromEntries(categories.map(({ id, daily_share }) => [id, daily_share])));
  }, [categories]);

  const mutate = async (path, method, body) => {
    if (busy) return false;
    setBusy(true);
    try {
      return await onChange(path, method, body);
    } finally {
      setBusy(false);
    }
  };

  const reorder = async (id, targetId) => {
    if (id === targetId || id == null) return;
    const ids = categories.map((row) => row.id);
    const target = ids.indexOf(targetId);
    ids.splice(ids.indexOf(id), 1);
    ids.splice(target, 0, id);
    await mutate('categories/order', 'PUT', { ids });
  };

  const total = Object.values(shares).reduce((sum, value) => sum + Number(value), 0);
  const showTags = tags.filter(({ name }) => name.toLowerCase().includes(tagSearch.trim().toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#C9A227] pb-2">
        <h1 className="font-editorial text-2xl font-bold">Categories &amp; Tags</h1>
        <button disabled={busy} type="button" className={primary} onClick={() => { setForm({}); setRemoval(null); }}>Add category</button>
      </div>
      {form && (
        <CategoryEditor key={form.row?.id ?? 'new'} row={form.row} rows={categories} busy={busy}
          onCancel={() => setForm(null)}
          onSubmit={async (body) => {
            if (await mutate(form.row ? 'categories/' + form.row.id : 'categories', form.row ? 'PUT' : 'POST', body)) setForm(null);
          }} />
      )}
      {removal && (
        <form className="vd-card space-y-3 p-4" onSubmit={async (event) => {
          event.preventDefault();
          const target = new FormData(event.currentTarget).get('target');
          if (await mutate('categories/' + removal.row.id + '/remove', 'POST', { action: removal.action, target_id: target ? Number(target) : null })) setRemoval(null);
        }}>
          <h2 className="font-semibold">{removal.action === 'merge' ? 'Merge ' : 'Delete '}{removal.row.name}</h2>
          <p className="text-sm text-[var(--text-muted)]">Articles and child categories move to the destination before this category is removed.</p>
          <label className="grid max-w-md gap-1 text-sm">Destination<select name="target" className={field} required={removal.action === 'merge' || removal.row.article_count > 0 || removal.row.is_default || categories.some((row) => row.parent_id === removal.row.id)}>
            <option value="">Select a destination</option>
            {categories.filter((row) => row.id !== removal.row.id).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          <div className="flex gap-2">
            <button disabled={busy} className={primary} type="submit">{removal.action === 'merge' ? 'Merge category' : 'Delete category'}</button>
            <button disabled={busy} className={button} type="button" onClick={() => setRemoval(null)}>Cancel</button>
          </div>
        </form>
      )}

      <form className="vd-card overflow-hidden" onSubmit={async (event) => {
        event.preventDefault();
        await mutate('categories/shares', 'PUT', { shares: Object.fromEntries(Object.entries(shares).map(([id, value]) => [id, Number(value)])) });
      }}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] p-4">
          <h2 className="font-editorial text-lg font-bold">Categories</h2>
          <p className="text-xs text-[var(--text-muted)]">Drag rows or use the arrow buttons to reorder the menu.</p>
        </div>
        <ol className="divide-y divide-[var(--divider)]">
          {categories.map((row, index) => (
            <li key={row.id} onDragOver={(event) => { if (dragged != null) event.preventDefault(); }}
              onDrop={(event) => { event.preventDefault(); reorder(dragged, row.id); setDragged(null); }}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-56 flex-1 items-center gap-2">
                <span draggable={!busy} onDragStart={(event) => { event.dataTransfer.setData('text/plain', String(row.id)); setDragged(row.id); }} onDragEnd={() => setDragged(null)} className="cursor-grab" title="Drag to reorder">
                  <GripVertical aria-hidden="true" className="h-4 w-4" />
                </span>
                <div>
                  <p className="font-semibold">{row.name} {row.is_default && <span className="text-xs text-[#C9A227]">Default</span>}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {row.article_count} articles · {row.show_in_menu ? 'Visible' : 'Hidden'}
                    {row.parent_id != null && ' · Child of ' + (categories.find(({ id }) => id === row.parent_id)?.name ?? '')}
                  </p>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs">Daily share
                <input aria-label={row.name + ' daily share'} type="number" min="0" max="100" step="1" required value={shares[row.id] ?? row.daily_share}
                  onChange={(event) => setShares((current) => ({ ...current, [row.id]: event.target.value }))} className={field + ' w-16'} />%
              </label>
              <div className="flex flex-wrap gap-1">
                <button aria-label={'Move ' + row.name + ' up'} disabled={busy || index === 0} type="button" className={button} onClick={() => reorder(row.id, categories[index - 1].id)}>↑</button>
                <button aria-label={'Move ' + row.name + ' down'} disabled={busy || index === categories.length - 1} type="button" className={button} onClick={() => reorder(row.id, categories[index + 1].id)}>↓</button>
                <button disabled={busy} type="button" className={button} onClick={() => { setForm({ row }); setRemoval(null); }}>Edit</button>
                <button disabled={busy || categories.length < 2} type="button" className={button} onClick={() => { setRemoval({ row, action: 'merge' }); setForm(null); }}>Merge</button>
                <button disabled={busy || categories.length < 2} type="button" className={button} onClick={() => { setRemoval({ row, action: 'delete' }); setForm(null); }}>Delete</button>
              </div>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--divider)] p-4 text-sm">
          <span>Total share {total}% / 100%</span>
          <button disabled={busy || total !== 100} className={primary} type="submit">Save scheduler shares</button>
        </div>
      </form>

      <section className="vd-card space-y-3 p-4">
        <h2 className="font-editorial text-lg font-bold">Tags</h2>
        <form className="flex flex-wrap gap-2" onSubmit={async (event) => {
          event.preventDefault();
          const name = tagName.trim();
          if (!name) return;
          const path = editedTag ? 'tags/' + encodeURIComponent(editedTag) : 'tags';
          if (await mutate(path, editedTag ? 'PUT' : 'POST', { name })) { setTagName(''); setEditedTag(null); }
        }}>
          <input aria-label={editedTag ? 'New tag name' : 'Tag name'} placeholder={editedTag ? 'New name' : 'Tag name'} required maxLength={80} value={tagName} onChange={(event) => setTagName(event.target.value)} className={field} />
          <button disabled={busy} className={primary} type="submit">{editedTag ? 'Rename tag' : 'Add tag'}</button>
          {editedTag && <button type="button" className={button} onClick={() => { setEditedTag(null); setTagName(''); }}>Cancel</button>}
        </form>
        <input aria-label="Search tags" placeholder="Search tags" value={tagSearch} onChange={(event) => setTagSearch(event.target.value)} className={field} />
        {showTags.length === 0 && <p className="text-sm text-[var(--text-muted)]">No matching tags.</p>}
        <ul className="max-h-80 divide-y divide-[var(--divider)] overflow-y-auto">
          {showTags.map(({ name, article_count }) => (
            <li key={name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>{name} · {article_count} articles</span>
              <div className="flex gap-2">
                <button disabled={busy} type="button" className={button} onClick={() => { setEditedTag(name); setTagName(name); }}>Rename</button>
                <button disabled={busy} type="button" className={button} onClick={() => {
                  if (window.confirm('Remove this tag from all articles?')) mutate('tags/' + encodeURIComponent(name), 'DELETE');
                }}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
