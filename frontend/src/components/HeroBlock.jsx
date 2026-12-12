import React from 'react';
import { ArrowRight } from 'lucide-react';
import { formatRelativeTime } from '../utils/formatters';

export default function HeroBlock({ articles = [], onOpenArticle, settings }) {
  if (!articles.length) return null;
  const now = Date.now();
  const age = (value) => Math.max(0, (now - Date.parse(value)) / 3600000);
  const rank = (article) => (article.quality_score ?? 5) * 2 ** (-age(article.published_at) / settings.half_life_hours);
  const eligible = settings ? articles.filter((article) =>
    (article.is_pinned && age(article.pinned_at || article.published_at) <= settings.max_hero_hours)
    || age(article.published_at) <= settings.max_hero_hours
  ) : articles;
  if (!eligible.length) return null;
  const pin = (article) => article.is_pinned && age(article.pinned_at || article.published_at) <= settings.max_hero_hours;
  const [lead, ...others] = settings ? [...eligible].sort((a, b) => Number(pin(b)) - Number(pin(a)) || rank(b) - rank(a)) : eligible;
  const side = others.slice(0, 4);

  return (
    <section aria-label="Lead and top stories" className="grid grid-cols-1 lg:grid-cols-12 gap-6 pb-8 border-b border-[var(--kn-divider)]">
      {/* Lead Story (7 cols) */}
      <article className="lg:col-span-7 kn-card overflow-hidden flex flex-col">
        <button type="button" onClick={() => onOpenArticle?.(lead)} className="text-left group cursor-pointer flex-1 flex flex-col">
          <div className="relative aspect-[16/9] w-full bg-slate-100 overflow-hidden">
            {lead.primary_image_url && (
              <img
                src={lead.primary_image_url}
                alt={lead.image_alt_text ?? lead.title}
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              />
            )}
            <div className="absolute top-3 left-3 flex items-center gap-2">
              {lead.article_type === 'BREAKING' && (
                <span className="px-2 py-0.5 rounded-[4px] bg-[#E63946] text-white text-[10px] font-extrabold uppercase tracking-wider inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> LIVE
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-[4px] bg-[#0C399C] text-white text-[10px] font-bold uppercase tracking-wider">
                {lead.category}
              </span>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-2.5 flex-1 flex flex-col justify-between">
            <div className="space-y-2">
              <h1 className="kn-headline text-2xl sm:text-3xl leading-tight text-[var(--kn-ink)] group-hover:text-[#0C399C] transition-colors">
                {lead.title}
              </h1>
              <p className="text-sm text-[var(--kn-muted)] leading-relaxed line-clamp-3">
                {lead.summary}
              </p>
            </div>
            <div className="pt-2 flex items-center justify-between text-xs text-[var(--kn-muted)] border-t border-[var(--kn-divider)]">
              <span className="font-semibold text-[#530080]">Kalpit News Desk · {formatRelativeTime(lead.published_at)}</span>
              <span className="inline-flex items-center gap-1 font-bold text-[#0C399C]">
                Read report <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>
        </button>
      </article>

      {/* Side 4 Stories (5 cols) */}
      <div className="lg:col-span-5 flex flex-col divide-y divide-[var(--kn-divider)] kn-card">
        <div className="px-4 py-3 bg-[var(--kn-surface)] border-b border-[var(--kn-divider)] flex items-center justify-between">
          <span className="text-xs font-extrabold uppercase tracking-wider text-[#0C399C]">Top Stories</span>
          <span className="text-[11px] font-semibold text-[var(--kn-muted)]">Updated IST</span>
        </div>
        {side.map((art) => (
          <button
            key={art.id || art.slug}
            type="button"
            onClick={() => onOpenArticle?.(art)}
            className="p-4 text-left flex gap-3.5 items-start hover:bg-[var(--kn-surface)] transition-colors group cursor-pointer"
          >
            {art.primary_image_url && (
              <img
                src={art.primary_image_url}
                alt={art.image_alt_text ?? art.title}
                className="w-24 h-16 rounded-[4px] object-cover shrink-0 bg-slate-100"
                loading="lazy"
              />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
                <span className={art.article_type === 'BREAKING' ? 'text-[#E63946]' : 'text-[#0C828A]'}>
                  {art.article_type === 'BREAKING' ? 'Breaking' : art.category}
                </span>
                <span className="text-[var(--kn-muted)] tabular-nums">· {formatRelativeTime(art.published_at)}</span>
              </div>
              <h2 className="font-bold text-sm leading-snug text-[var(--kn-ink)] line-clamp-2 group-hover:text-[#0C399C]">
                {art.title}
              </h2>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
