
import React from 'react';
import { ArrowRight, Clock, Newspaper } from 'lucide-react';
import { formatRelativeTime } from '../utils/formatters';

const CATEGORIES = [
  {
    name: 'India',
    image: 'https://images.unsplash.com/photo-1524492412937-b28074a5d7da?w=900',
  },
  {
    name: 'Gujarat',
    image: 'https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?w=900',
  },
  {
    name: 'World',
    image: 'https://images.unsplash.com/photo-1480714378408-67cf0d13bc1b?w=900',
  },
  {
    name: 'Business',
    image: 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=900',
  },
  {
    name: 'Tech',
    image: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=900',
  },
  {
    name: 'Sports',
    image: 'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?w=900',
  },
  {
    name: 'Entertainment',
    image: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=900',
  },
  {
    name: 'Science',
    image: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=900',
  },
  {
    name: 'Health',
    image: 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=900',
  },
];

const normalizeCategory = (category) =>
  String(category || '').trim().toLowerCase();

export const NEWS_CATEGORY_NAMES = CATEGORIES.map(({ name }) => name);

function NewsImage({ article, fallback }) {
  return (
    <div className="relative aspect-[16/9] overflow-hidden bg-slate-100">
      <img
        src={article.primary_image_url || fallback}
        alt={article.image_alt_text ?? (article.title || 'Kalpit News')}
        loading="lazy"
        onError={(event) => {
          event.currentTarget.onerror = null;
          event.currentTarget.src = fallback;
        }}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
      />

      <span className="absolute top-3 left-3 bg-[#0C399C] text-white px-3 py-1 rounded text-[10px] font-extrabold uppercase">
        {article.category}
      </span>
    </div>
  );
}

function NewsStory({ article, onOpenArticle, fallback }) {
  return (
    <article className="group kn-card overflow-hidden hover:border-[#0C399C] transition-all">
      <button
        type="button"
        onClick={() => onOpenArticle?.(article)}
        className="w-full text-left"
      >
        <NewsImage article={article} fallback={fallback} />

        <div className="p-4 space-y-2">
          <div className="flex items-center gap-2 text-[10px] text-[var(--kn-muted)]">
            <span className="font-bold uppercase text-[#0C828A]">
              {article.region || article.category}
            </span>
            <span>•</span>
            <Clock size={11} />
            <span>{formatRelativeTime(article.published_at)}</span>
          </div>

          <h3 className="font-extrabold text-base leading-snug text-[var(--kn-ink)] line-clamp-2 group-hover:text-[#0C399C]">
            {article.title}
          </h3>

          {article.summary && (
            <p className="text-xs text-[var(--kn-muted)] leading-relaxed line-clamp-3">
              {article.summary}
            </p>
          )}

          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0C399C] pt-1">
            Read Full Story <ArrowRight size={13} />
          </span>
        </div>
      </button>
    </article>
  );
}

function CategorySection({
  category,
  stories,
  onOpenArticle,
  onSelectCategory,
}) {
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between border-b-2 border-[#0C399C] pb-3">
        <div>
          <h2 className="kn-headline text-xl font-extrabold text-[var(--kn-ink)]">
            {category.name} News
          </h2>
          <p className="text-xs text-[var(--kn-muted)] mt-1">
            Latest {category.name} updates and reports
          </p>
        </div>

        <button
          type="button"
          onClick={() => onSelectCategory?.(category.name)}
          className="inline-flex items-center gap-1 text-xs font-bold text-[#0C399C] hover:underline"
        >
          View All <ArrowRight size={14} />
        </button>
      </div>

      {stories?.length ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {stories.map((article) => (
            <NewsStory
              key={article.id || article.slug}
              article={article}
              fallback={category.image}
              onOpenArticle={onOpenArticle}
            />
          ))}
        </div>
      ) : (
        <div className="kn-card p-6 text-center">
          <Newspaper className="mx-auto mb-2 text-[var(--kn-muted)]" size={28} />
          <p className="text-sm font-semibold text-[var(--kn-ink)]">
            {stories ? `No ${category.name} news available` : `Could not load ${category.name} news`}
          </p>
          <p className="text-xs text-[var(--kn-muted)] mt-1">
            {stories ? 'Check back for more stories.' : 'Refresh the page to try again.'}
          </p>
        </div>
      )}
    </section>
  );
}

export default function NewsSections({
  menu,
  articles = [],
  categoryArticles,
  onOpenArticle,
  onSelectCategory,
}) {
  if (!articles.length) return null;

  const topTen = articles.slice(0, 10);

  const explainers = articles
    .filter((article) => article.article_type === 'EXPLAINER')
    .slice(0, 4);

  return (
    <div className="space-y-10 pt-6">

      {/* TODAY'S TOP 10 */}
      <section className="kn-card p-5">
        <div className="flex items-center justify-between border-b-2 border-[#0C399C] pb-3 mb-4">
          <div>
            <h2 className="kn-headline text-xl font-extrabold">
              Today's Top Stories
            </h2>
            <p className="text-xs text-[var(--kn-muted)] mt-1">
              Latest important news from all categories
            </p>
          </div>
          <span className="text-xs font-bold text-[#530080]">
            TOP 10
          </span>
        </div>

        <div className="space-y-3">
          {topTen.map((article, index) => (
            <button
              key={article.id || article.slug}
              type="button"
              onClick={() => onOpenArticle?.(article)}
              className="w-full flex items-start gap-3 text-left group border-b border-[var(--kn-divider)] pb-3 last:border-0"
            >
              <span className="w-8 h-8 shrink-0 rounded bg-[#0C399C]/10 text-[#0C399C] flex items-center justify-center font-extrabold">
                {index + 1}
              </span>

              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-sm group-hover:text-[#0C399C]">
                  {article.title}
                </h3>
                <p className="text-[11px] text-[var(--kn-muted)] mt-1">
                  {article.category} · {formatRelativeTime(article.published_at)}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* EXPLAINERS */}
      {explainers.length > 0 && (
        <section className="space-y-4">
          <div className="border-b-2 border-[#530080] pb-3">
            <h2 className="kn-headline text-xl font-extrabold">
              Explainers & Deep Analysis
            </h2>
            <p className="text-xs text-[var(--kn-muted)] mt-1">
              Detailed reports and important explanations
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {explainers.map((article) => {
              const category = CATEGORIES.find(
                (item) =>
                  normalizeCategory(item.name) ===
                  normalizeCategory(article.category)
              );

              return (
                <NewsStory
                  key={article.id || article.slug}
                  article={article}
                  fallback={category?.image || CATEGORIES[0].image}
                  onOpenArticle={onOpenArticle}
                />
              );
            })}
          </div>
        </section>
      )}

      {/* ALL NEWS CATEGORIES */}
      <section className="space-y-8">
        <div className="border-b-2 border-[#0C399C] pb-3">
          <h2 className="kn-headline text-2xl font-extrabold">
            Explore All News
          </h2>
          <p className="text-sm text-[var(--kn-muted)] mt-1">
            Latest news from India, Gujarat and around the world.
          </p>
        </div>

        {(menu ?? CATEGORIES).map((category) => (
          <CategorySection
            key={category.name}
            category={{ ...category, image: CATEGORIES.find(({ name }) => name === category.name)?.image || CATEGORIES[0].image }}
            stories={categoryArticles[category.name]}
            onOpenArticle={onOpenArticle}
            onSelectCategory={onSelectCategory}
          />
        ))}
      </section>
    </div>
  );
}
