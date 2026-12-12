import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowUp, Bookmark, X } from 'lucide-react';
import Navbar from './components/Navbar';
import HeroBlock from './components/HeroBlock';
import NewsCard from './components/NewsCard';
import NewsSections, { NEWS_CATEGORY_NAMES } from './components/NewsSections';
import ShareModal from './components/ShareModal';
import Footer from './components/Footer';
import BrandLoader from './components/BrandLoader';
import ReaderLoginModal from './components/ReaderLoginModal';
import AdminLoginGate from './components/AdminLoginGate';
import AnalyticsConsent from './components/AnalyticsConsent';
import AdSlot, { articleAdSlots } from './components/AdSlot';
import {
  fetchFeed,
  fetchCategories,
  fetchSiteSettings,
  getReaderSession,
  getStoredAdminSession,
  likeArticle,
  logoutAdmin,
  logoutReader,
  trackVisit,
} from './services/api';

const ArticleDetail = lazy(() => import('./components/ArticleDetail'));
const AdminPortal = lazy(() => import('./views/AdminPortal'));

const BOOKMARKS_KEY = 'kalpit_news_bookmarks';
const LIKED_KEY = 'kalpit_news_likes';

function parseRoute() {
  const p = window.location.pathname || '/';
  if (p.startsWith('/admin')) return { view: 'admin', slug: null, inviteToken: new URLSearchParams(window.location.hash.slice(1)).get('invite') };
  if (p === '/latest') return { view: 'latest', slug: null };
  if (p.startsWith('/category/')) return { view: 'latest', slug: null, categorySlug: decodeURIComponent(p.slice('/category/'.length)) };
  if (p.startsWith('/news/')) return { view: 'article', slug: decodeURIComponent(p.replace('/news/', '').split('/')[0]) };
  return { view: 'home', slug: null };
}

export default function App() {
  const [route, setRoute] = useState(parseRoute);
  const [articles, setArticles] = useState([]);
  const [categoryArticles, setCategoryArticles] = useState({});
  const [feedError, setFeedError] = useState(false);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [taxonomy, setTaxonomy] = useState(null);
  const [taxonomyError, setTaxonomyError] = useState(false);
  const [siteSettings, setSiteSettings] = useState(null);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [latestPage, setLatestPage] = useState(1);

  const [activeArticle, setActiveArticle] = useState(null);
  const [shareTarget, setShareTarget] = useState(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [bookmarks, setBookmarks] = useState(() => {
    try { return JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || '[]'); } catch { return []; }
  });
  const [likedMap, setLikedMap] = useState(() => {
    try { return JSON.parse(localStorage.getItem(LIKED_KEY) || '{}'); } catch { return {}; }
  });

  const [reader, setReader] = useState(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [adminSession, setAdminSession] = useState(() => getStoredAdminSession());
  const [adminPreview, setAdminPreview] = useState(null);
  const endAdminSession = useCallback(() => {
    logoutAdmin();
    setAdminSession(null);
  }, []);
  const selectedEntry = taxonomy?.menu.find((category) => category.slug === route.categorySlug);
  const selectedCategory = selectedEntry?.name || 'All';
  const visibleCategories = taxonomy ? taxonomy.menu.filter((category) => category.show_in_menu) : null;
  const categoryNames = taxonomy?.categories ?? NEWS_CATEGORY_NAMES;

  const refreshTaxonomy = useCallback(async () => {
    try {
      const data = await fetchCategories();
      setTaxonomy(data);
      setTaxonomyError(false);
    } catch (error) {
      setTaxonomyError(true);
      throw error;
    }
  }, []);

  useEffect(() => { refreshTaxonomy().catch(() => {}); }, [refreshTaxonomy]);
  const refreshSiteSettings = useCallback(async () => { setSiteSettings(await fetchSiteSettings()); }, []);
  useEffect(() => { refreshSiteSettings().catch(() => {}); }, [refreshSiteSettings]);

  const navigate = useCallback((path) => {
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
    setRoute(parseRoute());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    getReaderSession().then((res) => setReader(res?.user || null)).catch(() => {});
  }, []);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 450);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (route.view === 'admin') return;
    trackVisit({ path: window.location.pathname, referrer: document.referrer, article_slug: route.slug });
    const hb = setInterval(() => {
      if (document.visibilityState === 'visible') {
        trackVisit({ path: window.location.pathname, article_slug: route.slug, is_heartbeat: true });
      }
    }, 30000);
    return () => clearInterval(hb);
  }, [route.view, route.slug, route.categorySlug]);

  useEffect(() => {
    if (route.view !== 'home' && route.view !== 'latest') return;
    if (route.categorySlug && !selectedEntry) return;

    let activeController = null;
    async function loadFeed({ silent = false } = {}) {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      const { signal } = controller;
      if (!silent) {
        setLoading(true);
        setFeedError(false);
      }
      const filters = {
        search: appliedSearch || undefined,
        signal,
      };
      const isLatest = route.view === 'latest';
      const categories = !isLatest && selectedCategory === 'All'
        ? taxonomy?.menu.filter((category) => category.show_in_menu).map(({ name }) => name) ?? NEWS_CATEGORY_NAMES
        : [];
      try {
        const [feed, sections] = await Promise.all([
          fetchFeed({
            ...filters,
            category: selectedCategory,
            limit: isLatest ? 100 : 40,
            offset: isLatest ? (latestPage - 1) * 100 : 0,
          }),
          Promise.allSettled(categories.map((category) => fetchFeed({ ...filters, category, limit: 6 }))),
        ]);
        if (signal.aborted) return;
        setArticles(feed.articles);
        setTotal(feed.total);
        setCategoryArticles((prev) => Object.fromEntries(sections.map((result, index) => [
          categories[index],
          result.status === 'fulfilled' ? result.value.articles : (silent ? prev[categories[index]] : undefined),
        ])));
        if (silent) setFeedError(false);
      } catch {
        if (signal.aborted || silent) return;
        setArticles([]);
        setTotal(0);
        setCategoryArticles({});
        setFeedError(true);
      } finally {
        if (!signal.aborted && !silent) setLoading(false);
      }
    }

    loadFeed();
    const refresh = () => {
      if (document.visibilityState === 'visible') loadFeed({ silent: true });
    };
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      activeController?.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [route.view, route.categorySlug, latestPage, selectedEntry, selectedCategory, appliedSearch, taxonomy]);

  const openCategory = (name) => {
    const category = taxonomy?.menu.find((item) => item.name === name);
    setLatestPage(1);
    navigate(name === 'All' ? '/' : `/category/${encodeURIComponent(category?.slug || name.toLowerCase())}`);
  };

  const openArticle = (art) => {
    setActiveArticle(art);
    navigate(`/news/${art.slug}`);
  };

  const toggleBookmark = (art) => {
    setBookmarks((prev) => {
      const exists = prev.some((b) => b.slug === art.slug);
      const next = exists ? prev.filter((b) => b.slug !== art.slug) : [art, ...prev];
      try { localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const handleToggleLike = async (art) => {
    const currently = Boolean(likedMap[art.id]);
    const nextAction = currently ? 'unlike' : 'like';
    setLikedMap((prev) => {
      const n = { ...prev, [art.id]: !currently };
      try { localStorage.setItem(LIKED_KEY, JSON.stringify(n)); } catch {}
      return n;
    });
    try {
      const res = await likeArticle(art.id, nextAction);
      setArticles((prev) => prev.map((a) => (a.id === art.id ? { ...a, likes_count: res.likes_count } : a)));
      if (activeArticle?.id === art.id) setActiveArticle((p) => ({ ...p, likes_count: res.likes_count }));
    } catch {}
  };

  const handleShared = (id, count) => {
    if (count == null) return;
    setArticles((prev) => prev.map((a) => (a.id === id ? { ...a, shares_count: count } : a)));
    if (activeArticle?.id === id) setActiveArticle((p) => ({ ...p, shares_count: count }));
  };

  // Admin route
  if (route.view === 'admin') {
    if (!adminSession || route.inviteToken) {
      return <AdminLoginGate key={route.inviteToken || 'login'} inviteToken={route.inviteToken} branding={siteSettings?.general}
        onSuccess={(session) => {
          if (route.inviteToken) {
            window.history.replaceState({}, '', '/admin');
            setRoute(parseRoute());
          }
          setAdminSession(session);
        }} onBackToSite={() => navigate('/')} />;
    }
    if (adminPreview) {
      return (
        <div className="min-h-screen bg-[var(--kn-bg)] p-4 sm:p-8">
          <Suspense fallback={<BrandLoader />}>
            <ArticleDetail slug={adminPreview.slug} initialArticle={adminPreview} adminToken={adminSession.access_token || adminSession.token} onBack={() => setAdminPreview(null)} />
          </Suspense>
        </div>
      );
    }
    return (
      <Suspense fallback={<BrandLoader className="min-h-screen" />}>
        <AdminPortal
          siteSettings={siteSettings}
          onSiteSettingsChange={refreshSiteSettings}
          categoryNames={categoryNames}
          onTaxonomyChange={refreshTaxonomy}
          adminSession={adminSession}
          onLockAdmin={endAdminSession}
          onAuthExpired={endAdminSession}
          onExitToUserPortal={() => navigate('/')}
          onSelectArticle={setAdminPreview}
        />
      </Suspense>
    );
  }

  const totalLatestPages = Math.max(1, Math.ceil(total / 100));

  return (
    <div className="min-h-screen flex flex-col bg-[var(--kn-bg)] text-[var(--kn-ink)]">
      <AnalyticsConsent integrations={siteSettings?.integrations} preferencesOpen={preferencesOpen} onClose={() => setPreferencesOpen(false)} />
      <Navbar
        branding={siteSettings?.general}
        categories={visibleCategories}
        selectedCategory={selectedCategory}
        onSelectCategory={openCategory}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        onSearchSubmit={() => {
          setAppliedSearch(searchQuery.trim());
          setLatestPage(1);
        }}
        onGoHome={() => {
          setLatestPage(1);
          setSearchQuery('');
          setAppliedSearch('');
          navigate('/');
        }}
        bookmarkCount={bookmarks.length}
        onOpenBookmarks={() => setBookmarksOpen(true)}
        reader={reader}
        onOpenLogin={() => setLoginOpen(true)}
        onLogoutReader={() => { logoutReader(); setReader(null); }}
      />
      <AdSlot name="header" enabled={route.view === 'article' ? articleAdSlots(siteSettings?.ad_slots).header : siteSettings?.ad_slots.header} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {route.view === 'article' ? (
          <Suspense fallback={<BrandLoader />}>
            <ArticleDetail
              adSlots={articleAdSlots(siteSettings?.ad_slots)}
              slug={route.slug}
              initialArticle={activeArticle}
              onBack={() => navigate('/')}
              isBookmarked={bookmarks.some((b) => b.slug === route.slug)}
              onToggleBookmark={toggleBookmark}
              isLiked={Boolean(activeArticle && likedMap[activeArticle.id])}
              onToggleLike={handleToggleLike}
              onOpenShare={setShareTarget}
            />
          </Suspense>
        ) : route.categorySlug && !taxonomy && taxonomyError ? (
          <p role="alert" className="kn-card p-6 text-center">Could not load categories. Refresh the page to try again.</p>
        ) : route.categorySlug && taxonomy && !selectedEntry ? (
          <p className="kn-card p-6 text-center">Category not found.</p>
        ) : loading || (route.categorySlug && !taxonomy) ? (
          <BrandLoader />
        ) : feedError ? (
          <p role="alert" className="kn-card p-6 text-center">Could not load news. Refresh the page to try again.</p>
        ) : articles.length === 0 && route.view !== 'latest' ? (
          <p className="kn-card p-6 text-center">
            No {selectedCategory === 'All' ? '' : `${selectedCategory} `}news available
            {appliedSearch ? ' for this search.' : '.'}
          </p>
        ) : route.view === 'latest' ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--kn-divider)] pb-4">
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0C399C] hover:underline cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Home
                </button>
                <h1 className="kn-headline text-2xl sm:text-3xl">{selectedEntry ? `${selectedEntry.name} News` : 'All Kalpit News'} ({total})</h1>
                {selectedEntry?.seo_intro && <p className="max-w-3xl whitespace-pre-line text-sm text-[var(--kn-muted)]">{selectedEntry.seo_intro}</p>}
              </div>
              <span className="text-xs text-[var(--kn-muted)] tabular-nums">Page {latestPage} of {totalLatestPages} · 100/page</span>
            </div>

            {articles.length === 0 ? (
              <p className="kn-card p-6 text-center">No news available for this page.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {articles.map((art) => (
                  <NewsCard
                    key={art.id || art.slug}
                    article={art}
                    onOpen={openArticle}
                    onToggleLike={handleToggleLike}
                    onOpenShare={setShareTarget}
                    isLiked={Boolean(likedMap[art.id])}
                  />
                ))}
              </div>
            )}

            {totalLatestPages > 1 && (
              <div className="flex justify-center gap-2 pt-4">
                <button type="button" disabled={latestPage <= 1} onClick={() => setLatestPage((p) => p - 1)} className="px-4 py-2 rounded-[6px] border border-[var(--kn-divider)] text-xs font-bold disabled:opacity-40 cursor-pointer">Prev</button>
                <button type="button" disabled={latestPage >= totalLatestPages} onClick={() => setLatestPage((p) => p + 1)} className="px-4 py-2 rounded-[6px] border border-[var(--kn-divider)] text-xs font-bold disabled:opacity-40 cursor-pointer">Next</button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-8">
            <HeroBlock articles={articles} onOpenArticle={openArticle} settings={siteSettings?.hero} />

            <section aria-label="Latest news">
              <div className="flex items-center justify-between mb-4 pb-2 border-b-2 border-[#0C399C]">
                <h2 className="kn-headline text-xl">
                  {selectedCategory === 'All' ? 'Latest Dispatches' : selectedCategory}
                </h2>
                <button
                  type="button"
                  onClick={() => { setLatestPage(1); navigate('/latest'); }}
                  className="text-xs font-bold text-[#0C399C] hover:underline cursor-pointer"
                >
                  View More ({total}) →
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {articles.slice(0, 9).map((art) => (
                  <NewsCard
                    key={art.id || art.slug}
                    article={art}
                    onOpen={openArticle}
                    onToggleLike={handleToggleLike}
                    onOpenShare={setShareTarget}
                    isLiked={Boolean(likedMap[art.id])}
                  />
                ))}
              </div>
            </section>
            {selectedCategory === 'All' && <AdSlot name="home" enabled={siteSettings?.ad_slots.home} />}

            {selectedCategory === 'All' && (
              <NewsSections
                menu={visibleCategories}
                articles={articles}
                categoryArticles={categoryArticles}
                onOpenArticle={openArticle}
                onSelectCategory={openCategory}
              />
            )}
          </div>
        )}
      </main>

      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Scroll to top"
          className="fixed bottom-6 right-5 z-40 w-11 h-11 rounded-full bg-[#0C399C] text-white shadow-lg flex items-center justify-center cursor-pointer"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      )}

      <Footer
        branding={siteSettings?.general}
        onCookieSettings={siteSettings?.integrations.ga4_id || siteSettings?.integrations.clarity_id ? () => setPreferencesOpen(true) : undefined}
        categories={visibleCategories?.map(({ name }) => name)}
        onSelectCategory={openCategory}
        onOpenAll={() => { setLatestPage(1); navigate('/latest'); }}
        onGoHome={() => {
          setLatestPage(1);
          navigate('/');
        }}
      />

      <ShareModal article={shareTarget} onClose={() => setShareTarget(null)} onShared={handleShared} />
      <ReaderLoginModal open={loginOpen} onClose={() => setLoginOpen(false)} onSuccess={setReader} />

      {bookmarksOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setBookmarksOpen(false)}>
          <div className="w-full max-w-md bg-[var(--kn-bg)] h-full p-5 flex flex-col shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 border-b border-[var(--kn-divider)]">
              <h2 className="kn-headline text-lg inline-flex items-center gap-2"><Bookmark className="w-4 h-4 text-[#0C399C]" /> Saved ({bookmarks.length})</h2>
              <button type="button" onClick={() => setBookmarksOpen(false)} className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[var(--kn-divider)] mt-3">
              {bookmarks.map((b) => (
                <button
                  key={b.slug}
                  type="button"
                  onClick={() => { setBookmarksOpen(false); openArticle(b); }}
                  className="w-full py-3 text-left hover:bg-[var(--kn-surface)] px-2 rounded cursor-pointer"
                >
                  <p className="text-xs font-bold">{b.title}</p>
                  <p className="text-[11px] text-[var(--kn-muted)]">{b.category}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
