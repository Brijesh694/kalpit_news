import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowLeft, Bookmark, ChevronDown, Heart, MessageSquare, Share2 } from 'lucide-react';
import BrandLoader from './BrandLoader';
import AdSlot from './AdSlot';
import { estimateReadMinutes, formatIstDate } from '../utils/formatters';
import { fetchArticleBySlug, getArticleComments, postArticleComment } from '../services/api';

function articleParagraphSlots() {
  return (tree) => {
    let count = 0;
    for (const node of tree.children) {
      if (node.type !== 'paragraph') continue;
      count += 1;
      if (count === 3 || count === 7) {
        node.data = { ...node.data, hProperties: { ...node.data?.hProperties, 'data-spot': `article_p${count}` } };
      }
    }
  };
}

export default function ArticleDetail({
  slug,
  initialArticle = null,
  adSlots = {},
  adminToken,
  onBack,
  isBookmarked = false,
  onToggleBookmark,
  isLiked = false,
  onToggleLike,
  onOpenShare,
}) {
  const [article, setArticle] = useState(initialArticle);
  const [loading, setLoading] = useState(!initialArticle?.content);
  const [progress, setProgress] = useState(0);
  const [openFaq, setOpenFaq] = useState(0);
  const [comments, setComments] = useState([]);
  const [author, setAuthor] = useState('');
  const [commentText, setCommentText] = useState('');
  const [posting, setPosting] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchArticleBySlug(slug, adminToken)
      .then((res) => {
        if (!active) return;
        if (res?.article) setArticle(res.article);
      })
      .catch((error) => {
        if (active && [404, 410].includes(error.status)) setArticle(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [slug, adminToken]);

  useEffect(() => {
    if (!article?.id) return;
    getArticleComments(article.id)
      .then((rows) => setComments(Array.isArray(rows) ? rows : []))
      .catch(() => {});
  }, [article?.id]);

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const total = doc.scrollHeight - window.innerHeight;
      setProgress(total > 0 ? Math.min(100, Math.round((window.scrollY / total) * 100)) : 0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleCommentSubmit = async (e) => {
    e.preventDefault();
    if (!article?.id || !commentText.trim() || posting) return;
    setPosting(true);
    try {
      const created = await postArticleComment(article.id, author.trim() || 'Reader', commentText.trim());
      setComments((prev) => [created, ...prev]);
      setCommentText('');
    } finally {
      setPosting(false);
    }
  };

  if (loading && !article) return <BrandLoader label="Loading report..." />;
  if (!article) return null;

  const takeaways = Array.isArray(article.key_takeaways) ? article.key_takeaways : [];
  const faq = Array.isArray(article.faq) ? article.faq : [];

  return (
    <article className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Reading Progress Bar */}
      <div className="fixed top-0 left-0 right-0 h-1 z-50 bg-transparent">
        <div className="h-full bg-[#0C399C] transition-[width] duration-150" style={{ width: `${progress}%` }} />
      </div>

      <div className="flex justify-center sm:justify-start">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap px-4 py-2 min-h-[40px] rounded-[6px] border border-[var(--kn-divider)] bg-[var(--kn-surface)] text-xs font-bold text-[#0C399C] hover:border-[#0C399C] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back to News</span>
        </button>
      </div>

      <header className="space-y-3 border-b border-[var(--kn-divider)] pb-5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-0.5 rounded-[4px] bg-[#0C399C] text-white font-bold uppercase tracking-wider">
            {article.category}
          </span>
          {article.article_type === 'BREAKING' && (
            <span className="px-2 py-0.5 rounded-[4px] bg-[#E63946] text-white font-extrabold uppercase tracking-wider">LIVE</span>
          )}
          <span className="text-[var(--kn-muted)] tabular-nums">{estimateReadMinutes(article)} min read</span>
        </div>

        <h1 className="kn-headline text-3xl sm:text-4xl leading-tight text-[var(--kn-ink)]">
          {article.title}
        </h1>

        {article.summary && (
          <p className="text-base text-[var(--kn-muted)] leading-relaxed">{article.summary}</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-[var(--kn-muted)]">
          <div>
            <span className="font-bold text-[#530080]">Kalpit News Desk</span> ·{' '}
            <span className="tabular-nums">{formatIstDate(article.published_at || article.created_at)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleLike?.(article)}
              className={`px-3 py-1.5 rounded-[6px] border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                isLiked ? 'border-[#E63946] text-[#E63946]' : 'border-[var(--kn-divider)] hover:border-[#0C399C]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
              <span className="tabular-nums">{article.likes_count || 0}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenShare?.(article)}
              className="px-3 py-1.5 rounded-[6px] border border-[var(--kn-divider)] hover:border-[#0C399C] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="tabular-nums">{article.shares_count || 0}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleBookmark?.(article)}
              className={`px-3 py-1.5 rounded-[6px] border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                isBookmarked ? 'bg-[#0C399C] text-white border-[#0C399C]' : 'border-[var(--kn-divider)] hover:border-[#0C399C]'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>{isBookmarked ? 'Saved' : 'Save'}</span>
            </button>
          </div>
        </div>
      </header>

      {article.primary_image_url && (
        <figure className="space-y-1.5">
          <img
            src={article.primary_image_url}
            alt={article.image_alt_text ?? article.title}
            className="w-full aspect-[16/9] object-cover rounded-[6px] border border-[var(--kn-divider)]"
          />
          {article.is_ai_image && (
            <figcaption className="text-[11px] text-[var(--kn-muted)]">AI-generated illustration</figcaption>
          )}
        </figure>
      )}

      {takeaways.length > 0 && (
        <div className="rounded-[6px] border-l-4 border-l-[#0C399C] border border-[var(--kn-divider)] bg-[var(--kn-surface)] p-5 space-y-2">
          <h2 className="kn-headline text-sm uppercase tracking-wider text-[#0C399C]">Key Takeaways</h2>
          <ul className="list-disc pl-5 space-y-1.5 text-sm text-[var(--kn-ink)]">
            {takeaways.map((t, i) => <li key={i}>{t}</li>)}
          </ul>
        </div>
      )}

      <div className="prose prose-slate flow-root max-w-none text-[16px] leading-[1.75] text-[var(--kn-ink)]">
        <AdSlot name="sidebar" enabled={adSlots.sidebar} />
        <ReactMarkdown remarkPlugins={[remarkGfm, articleParagraphSlots]} components={{
          p: ({ node, 'data-spot': spot, ...props }) => <><p {...props} />{spot && <AdSlot name={spot} enabled={adSlots[spot]} />}</>,
        }}>
          {article.content || article.summary || ''}
        </ReactMarkdown>
      </div>

      {faq.length > 0 && (
        <section className="space-y-3 pt-4 border-t border-[var(--kn-divider)]">
          <h2 className="kn-headline text-xl">Frequently Asked Questions</h2>
          <div className="divide-y divide-[var(--kn-divider)] kn-card">
            {faq.map((item, idx) => (
              <div key={idx} className="p-4">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? -1 : idx)}
                  className="w-full flex items-center justify-between text-left font-bold text-sm cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown className={`w-4 h-4 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
                </button>
                {openFaq === idx && (
                  <p className="mt-2 text-sm text-[var(--kn-muted)] leading-relaxed">{item.a}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <p className="text-xs font-mono text-[var(--kn-muted)] pt-2 border-t border-[var(--kn-divider)]">
        Article code: {article.article_code || `KN-${article.id}`}
      </p>
      <AdSlot name="article_end" enabled={adSlots.article_end} />

      {/* Comments Section */}
      <section id="comments-section" className="kn-card p-5 space-y-4">
        <h2 className="kn-headline text-lg flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#0C399C]" />
          Reader Discussion ({comments.length})
        </h2>
        <form onSubmit={handleCommentSubmit} className="space-y-3">
          <input
            type="text"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="Your name (optional)"
            className="w-full h-10 px-3 rounded-[6px] border border-[var(--kn-divider)] bg-[var(--kn-surface)] text-sm outline-none"
          />
          <textarea
            rows={3}
            required
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Share a factual comment..."
            className="w-full p-3 rounded-[6px] border border-[var(--kn-divider)] bg-[var(--kn-surface)] text-sm outline-none resize-none"
          />
          <button
            type="submit"
            disabled={posting}
            className="px-5 py-2.5 rounded-[6px] bg-[#0C399C] text-white text-xs font-bold hover:opacity-95 cursor-pointer disabled:opacity-50"
          >
            {posting ? 'Posting...' : 'Post Comment'}
          </button>
        </form>

        <div className="divide-y divide-[var(--kn-divider)]">
          {comments.map((c) => (
            <div key={c.id} className="py-3 space-y-1">
              <p className="text-xs font-bold text-[var(--kn-ink)]">{c.author_name}</p>
              <p className="text-sm text-[var(--kn-muted)]">{c.content}</p>
            </div>
          ))}
        </div>
      </section>
    </article>
  );
}
