import React from 'react';
import { Heart, MessageSquare, Share2 } from 'lucide-react';
import { formatRelativeTime } from '../utils/formatters';

export default function NewsCard({ article, onOpen, onToggleLike, onOpenShare, isLiked = false }) {
  const isBreaking = article.article_type === 'BREAKING';

  return (
    <article className="kn-card overflow-hidden flex flex-col justify-between hover:border-[#0C399C]/50 transition-colors">
      <button type="button" onClick={() => onOpen?.(article)} className="text-left group cursor-pointer">
        <div className="relative aspect-[16/9] bg-slate-100 overflow-hidden">
          {article.primary_image_url && (
            <img
              src={article.primary_image_url}
              alt={article.image_alt_text ?? article.title}
              loading="lazy"
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          )}
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
            {isBreaking && (
              <span className="px-2 py-0.5 rounded-[4px] bg-[#E63946] text-white text-[10px] font-extrabold uppercase tracking-wider">
                LIVE
              </span>
            )}
            <span className="px-2 py-0.5 rounded-[4px] bg-[#0C399C] text-white text-[10px] font-bold uppercase tracking-wider">
              {article.category}
            </span>
          </div>
        </div>

        <div className="p-4 space-y-2">
          <div className="text-[11px] font-semibold text-[var(--kn-muted)] tabular-nums">
            {article.region || 'India'} · {formatRelativeTime(article.published_at)}
          </div>
          <h3 className="font-extrabold text-base leading-snug text-[var(--kn-ink)] line-clamp-2 group-hover:text-[#0C399C] transition-colors">
            {article.title}
          </h3>
          {article.summary && (
            <p className="text-xs text-[var(--kn-muted)] line-clamp-2 leading-relaxed">
              {article.summary}
            </p>
          )}
        </div>
      </button>

      <div className="px-4 py-2.5 border-t border-[var(--kn-divider)] bg-[var(--kn-surface)] flex items-center justify-between text-xs text-[var(--kn-muted)]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onToggleLike?.(article)}
            className={`inline-flex items-center gap-1 font-semibold cursor-pointer ${isLiked ? 'text-[#E63946]' : 'hover:text-[#0C399C]'}`}
          >
            <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
            <span className="tabular-nums">{article.likes_count || 0}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenShare?.(article)}
            className="inline-flex items-center gap-1 font-semibold hover:text-[#0C399C] cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="tabular-nums">{article.shares_count || 0}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onOpen?.(article)}
          className="inline-flex items-center gap-1 font-semibold text-[#0C399C] hover:underline cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Read</span>
        </button>
      </div>
    </article>
  );
}
