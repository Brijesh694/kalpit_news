import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Sparkles } from 'lucide-react';
import BrandLoader from '../../components/BrandLoader';

const STAGES = [
  ['research', 'Researching the brief'],
  ['write', 'Writing the article'],
  ['gate', 'Checking quality and sensitivity'],
  ['image', 'Selecting an editorial image'],
];
const CHECKS = {
  research_found: 'Corroborating material found',
  minimum_score_met: 'Minimum quality score met',
  sensitivity_check_passed: 'Sensitivity check passed',
};
const STATUS = { PUBLISHED: 'Published', READY: 'Ready buffer', DRAFT: 'Draft', IN_REVIEW: 'Held for review' };
const ERRORS = {
  no_new_items: 'A matching brief or article already exists.',
  duplicate_after_draft: 'The resulting draft matched an existing article.',
  llm_failed: 'The writing service did not return a complete draft.',
  generation_failed: 'Generation failed for this brief.',
};

const control = 'mt-1 block w-full rounded-lg border border-[var(--divider)] bg-[var(--input-bg)] px-3 py-2 text-sm';
const button = 'inline-flex items-center gap-2 rounded-lg bg-[#14213D] px-4 py-2 text-sm font-semibold text-[#C9A227] disabled:opacity-50';

function GenerationResult({ article, publishing, onPublish }) {
  const report = article.generation_report;
  return (
    <section className="vd-card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs text-[var(--text-muted)]">{article.article_code} · {article.category} · {article.language}</p>
          <h2 className="font-editorial text-xl font-bold">{article.title}</h2>
          <p className="text-sm font-semibold">{STATUS[article.status] || article.status}</p>
        </div>
        {article.status !== 'PUBLISHED' && (
          <button type="button" className={button} disabled={publishing} onClick={() => onPublish(article)}>
            {publishing ? 'Publishing…' : 'Publish'}
          </button>
        )}
      </div>
      {report && (
        <div className="rounded-lg border border-[var(--divider)] p-4">
          <h3 className="font-editorial font-bold">Quality Report</h3>
          <p className="mt-1 text-sm">Score {report.score} / 10 · Required {report.threshold} / 10</p>
          <ul className="mt-2 space-y-1 text-sm">
            {Object.entries(CHECKS).map(([key, label]) => (
              <li key={key} className="flex justify-between gap-3">
                <span>{label}</span><strong>{report.checks[key] ? 'Pass' : 'Review'}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-3">
        <h3 className="font-editorial text-lg font-bold">Preview</h3>
        {article.primary_image_url && (
          <figure>
            <img src={article.primary_image_url} alt={article.image_alt_text ?? article.title} className="max-h-64 w-full rounded-lg bg-slate-900/10 object-contain" />
            {article.image_attribution && <figcaption className="mt-1 text-xs text-[var(--text-muted)]">{article.image_attribution}</figcaption>}
          </figure>
        )}
        <p className="font-semibold">{article.summary}</p>
        <div className="space-y-3 text-sm leading-relaxed [&_h2]:text-base [&_h2]:font-bold [&_ul]:list-disc [&_ul]:pl-6">
          <ReactMarkdown>{article.content}</ReactMarkdown>
        </div>
      </div>
    </section>
  );
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

export default function GeneratePage({ categories, languages = ['en', 'hi', 'gu'], onGenerate, onPublish }) {
  const [brief, setBrief] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [category, setCategory] = useState(categories[0] || 'India');
  const [language, setLanguage] = useState('en');
  const [mode, setMode] = useState('draft');
  const [articleType, setArticleType] = useState('REPORT');
  const [running, setRunning] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [message, setMessage] = useState('');
  const [job, setJob] = useState(null);
  const [selected, setSelected] = useState(null);
  const controller = useRef(null);

  useEffect(() => () => controller.current?.abort(), []);

  const generate = async (briefs, resetInput) => {
    if (!briefs.length || controller.current) return;
    if (briefs.length > 50 || briefs.some((line) => line.length > 500)) {
      setMessage('Enter up to 50 briefs, with no more than 500 characters per line.');
      return;
    }
    const request = new AbortController();
    controller.current = request;
    setRunning(true);
    setMessage('');
    setJob({ briefs, stage: 0, results: {} });
    setSelected(null);
    const failedBriefs = [];
    try {
      await onGenerate({ briefs, category, language, mode, article_type: articleType }, (event) => {
        if (event.type === 'progress') {
          const stage = STAGES.findIndex(([key]) => key === event.stage);
          setJob((current) => ({ ...current, stage: event.index * STAGES.length + Math.max(stage, 0) }));
          return;
        }
        if (event.type === 'error') failedBriefs.push(briefs[event.index]);
        if (event.type === 'result') setSelected((current) => current ?? event.index);
        setJob((current) => ({
          ...current,
          stage: (event.index + 1) * STAGES.length,
          results: { ...current.results, [event.index]: event },
        }));
      }, request.signal);
      resetInput(failedBriefs.join('\n'));
      setMessage(String(briefs.length - failedBriefs.length) + ' of ' + briefs.length + ' briefs generated.');
    } catch (error) {
      if (!request.signal.aborted) setMessage(error.message || 'Generation failed.');
    } finally {
      controller.current = null;
      if (!request.signal.aborted) setRunning(false);
    }
  };

  const publish = async (article) => {
    if (article.status === 'IN_REVIEW' && !window.confirm('Publish this article after reviewing the flagged checks?')) return;
    setPublishing(true);
    try {
      if (await onPublish(article.id)) {
        setJob((current) => ({
          ...current,
          results: Object.fromEntries(Object.entries(current.results).map(([index, result]) => [
            index, result.article?.id === article.id ? { ...result, article: { ...result.article, status: 'PUBLISHED' } } : result,
          ])),
        }));
      }
    } finally {
      setPublishing(false);
    }
  };

  const completed = Object.keys(job?.results ?? {}).length;
  const activeStage = STAGES[(job?.stage ?? 0) % STAGES.length][1];
  const currentArticle = selected == null ? null : job?.results[selected]?.article;

  return (
    <div className="space-y-5">
      <h1 className="border-b-2 border-[#C9A227] pb-2 font-editorial text-2xl font-bold">Generate News Article</h1>

      <fieldset disabled={running} className="vd-card grid gap-3 p-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)} className={control}>
          {categories.map((item) => <option key={item}>{item}</option>)}
        </select></label>
        <label>Language<select value={language} onChange={(event) => setLanguage(event.target.value)} className={control}>
          {languages.map((code) => <option key={code} value={code}>{languageNames.of(code)}</option>)}
        </select></label>
        <label>Mode<select value={mode} onChange={(event) => setMode(event.target.value)} className={control}>
          <option value="publish">Publish now</option><option value="buffer">Add to buffer</option><option value="draft">Save as draft</option>
        </select></label>
        <label>Article type<select value={articleType} onChange={(event) => setArticleType(event.target.value)} className={control}>
          <option value="REPORT">News report</option><option value="BREAKING">Breaking</option><option value="EXPLAINER">Explainer</option>
        </select></label>
      </fieldset>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <form className="vd-card space-y-4 p-5" onSubmit={(event) => { event.preventDefault(); if (brief.trim()) generate([brief.trim()], setBrief); }}>
          <h2 className="font-editorial text-lg font-bold">Write an article from one line</h2>
          <label className="block text-sm">One-line brief<input value={brief} onChange={(event) => setBrief(event.target.value)}
            maxLength={500} required disabled={running} className={control} /></label>
          <button type="submit" className={button} disabled={running || !brief.trim()}><Sparkles className="h-4 w-4" /> Generate article</button>
        </form>

        <form className="vd-card space-y-4 p-5" onSubmit={(event) => {
          event.preventDefault();
          generate(bulkText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean), setBulkText);
        }}>
          <h2 className="font-editorial text-lg font-bold">Bulk Brief</h2>
          <label className="block text-sm">One brief per line, up to 50<textarea rows={4} value={bulkText} onChange={(event) => setBulkText(event.target.value)}
            required disabled={running} className={control} /></label>
          <button type="submit" className={button} disabled={running || !bulkText.trim()}>Generate bulk briefs</button>
        </form>
      </div>

      {running && job && (
        <section className="vd-card p-5 text-center">
          <BrandLoader label={completed === job.briefs.length ? 'Finishing generation' : activeStage} className="py-3" />
          <progress className="w-full max-w-xl accent-[#C9A227]" aria-label="Generation progress"
            max={job.briefs.length * STAGES.length} value={job.stage} />
          <p className="mt-1 text-xs text-[var(--text-muted)]">{completed} / {job.briefs.length} briefs processed</p>
        </section>
      )}

      {message && <p role="status" className="vd-card p-3 text-sm">{message}</p>}
      {job && completed > 0 && (
        <section className="vd-card divide-y divide-[var(--divider)]">
          {Object.entries(job.results).map(([index, result]) => (
            <div key={index} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span>{result.article?.title || job.briefs[index]}</span>
              {result.article ? (
                <button type="button" aria-pressed={Number(index) === selected} className="rounded-lg border border-[var(--divider)] px-3 py-1"
                  onClick={() => setSelected(Number(index))}>{STATUS[result.article.status]} · View preview</button>
              ) : <p className="text-xs text-[var(--text-muted)]">{ERRORS[result.reason] || 'Could not generate this brief.'}</p>}
            </div>
          ))}
        </section>
      )}
      {currentArticle && <GenerationResult article={currentArticle} publishing={publishing} onPublish={publish} />}
    </div>
  );
}
