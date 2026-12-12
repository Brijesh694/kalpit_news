import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  ChevronDown,
  FileText,
  FolderTree,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sparkles,
  Sun,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import './admin.css';

export const ADMIN_NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'articles', label: 'Articles', icon: FileText },
  { id: 'generate', label: 'Generate', icon: Sparkles },
  { id: 'categories', label: 'Categories & Tags', icon: FolderTree },
  { id: 'media', label: 'Media', icon: ImageIcon },
  { id: 'pipeline', label: 'Pipeline', icon: Workflow },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'source_requests', label: 'Source Requests', icon: Inbox },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'users', label: 'Users', icon: Users },
];

export default function AdminShell({
  branding,
  activeTab,
  onSelectTab,
  adminTheme = 'light',
  onToggleTheme,
  onExitToPublic,
  onLogout,
  publishedToday = 0,
  dailyTarget = 200,
  alerts = [],
  activities = [],
  articles = [],
  categories = [],
  onSelectArticle,
  children,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [bellOpen, setBellOpen] = useState(false);
  const [bellTab, setBellTab] = useState('alerts');
  const [profileOpen, setProfileOpen] = useState(false);

  const bellRef = useRef(null);
  const profileRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
        setBellOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onDown = (e) => {
      if (bellRef.current && !bellRef.current.contains(e.target)) setBellOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target)) setProfileOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);

  const statusInfo = useMemo(() => {
    const now = new Date();
    const istMinutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % 1440;
    const expected = Math.round((dailyTarget * istMinutes) / 1440);
    if (publishedToday >= expected - 8) return { label: 'On track', dot: 'bg-emerald-500' };
    if (publishedToday >= expected - 25) return { label: 'Catch-up', dot: 'bg-[#C9A227]' };
    return { label: 'Behind', dot: 'bg-[#7A1F2B]' };
  }, [publishedToday, dailyTarget]);

  const cmdResults = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    return {
      pages: ADMIN_NAV_ITEMS.filter((n) => !q || n.label.toLowerCase().includes(q)),
      articles: articles.filter((a) => !q || `${a.title} ${a.slug} ${a.article_code || ''}`.toLowerCase().includes(q)).slice(0, 6),
      categories: categories.filter((c) => !q || c.toLowerCase().includes(q)).slice(0, 4),
    };
  }, [cmdQuery, articles, categories]);

  const unreadAlerts = alerts.filter((a) => !a.ack).length;
  const isDark = adminTheme === 'dark';

  return (
    <div
      data-theme={adminTheme}
      data-tab={activeTab}
      className={`kn-admin min-h-screen flex transition-colors ${
        isDark ? 'bg-[#0C1426] text-[#FBF8F1]' : 'bg-[#FBF8F1] text-[#14213D]'
      }`}
    >
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setMobileOpen(false)} aria-hidden="true" />
      )}

      {/* Court Navy Sidebar (#14213D) with Gold (#C9A227) Active Indicator */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-[#14213D] text-[#FBF8F1] border-r border-[#FBF8F1]/12 transition-all duration-200 lg:static ${
          collapsed ? 'lg:w-[72px]' : 'lg:w-64'
        } ${mobileOpen ? 'translate-x-0 w-64' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#FBF8F1]/12 px-4">
          <button
            type="button"
            onClick={() => { onSelectTab('dashboard'); setMobileOpen(false); }}
            className="flex items-center gap-2 cursor-pointer"
            aria-label={(branding?.site_name || 'Kalpit News') + ' Admin Dashboard'}
          >
            {collapsed ? (
              <img src="/brand/icon.svg" alt="Kalpit News" className="h-9 w-9 shrink-0" />
            ) : (
              <img src={activeTab === 'source_requests' && !isDark
                ? branding?.logo_light || '/brand/logo-light.svg'
                : branding?.logo_dark || '/brand/logo-dark-transparent.svg'} alt={branding?.site_name || 'Kalpit News'} className="h-7 w-auto object-contain" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden p-1.5 text-[#A9B0BF] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav aria-label="Kalpit News Admin Navigation" className="flex-1 overflow-y-auto p-3 space-y-1">
          {ADMIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                aria-current={active ? 'page' : undefined}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  setMobileOpen(false);
                }}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 rounded-[8px] px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer border-l-[3px] ${
                  active
                    ? 'border-[#C9A227] bg-[#FBF8F1]/10 text-[#C9A227] font-semibold'
                    : 'border-transparent text-[#FBF8F1]/80 hover:bg-[#FBF8F1]/5 hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#C9A227]' : ''}`} />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#FBF8F1]/12 p-3">
          <button
            type="button"
            onClick={onExitToPublic}
            className="w-full flex items-center gap-2.5 rounded-[8px] px-3 py-2 text-xs font-semibold text-[#FBF8F1]/80 hover:bg-[#FBF8F1]/10 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#C9A227] shrink-0" />
            {!collapsed && <span>Back to Public Site</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header
          className={`sticky top-0 z-30 h-16 border-b px-4 sm:px-6 flex items-center justify-between gap-3 ${
            isDark ? 'bg-[#14213D] border-[#FBF8F1]/12' : 'bg-white border-[#14213D]/12'
          }`}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-[8px] border border-[var(--divider)] cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:inline-flex p-2 rounded-[8px] border border-[var(--divider)] hover:border-[#C9A227] cursor-pointer"
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden md:inline-flex items-center gap-2 rounded-[8px] border border-[var(--divider)] px-3 py-1.5 text-xs font-semibold tabular-nums">
              <span className={`w-2 h-2 rounded-full ${statusInfo.dot}`} />
              <span>Today {publishedToday} / {dailyTarget} · {statusInfo.label}</span>
            </div>

            {/* Bell */}
            <div ref={bellRef} className="relative">
              <button
                type="button"
                onClick={() => setBellOpen((v) => !v)}
                aria-label="Alerts and Activity"
                className="relative h-9 w-9 rounded-[8px] border border-[var(--divider)] flex items-center justify-center hover:border-[#C9A227] cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadAlerts > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-[16px] rounded-full bg-[#7A1F2B] px-1 text-[10px] font-bold text-white flex items-center justify-center">
                    {unreadAlerts}
                  </span>
                )}
              </button>

              {bellOpen && (
                <div className="absolute right-0 top-[calc(100%+8px)] w-80 sm:w-96 rounded-[8px] border border-[var(--divider)] bg-[var(--vd-surface)] shadow-xl p-3 z-50">
                  <div className="flex gap-2 border-b border-[var(--divider)] pb-2 mb-2">
                    {['alerts', 'activity'].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setBellTab(t)}
                        className={`px-3 py-1 rounded-[8px] text-xs font-semibold capitalize cursor-pointer ${
                          bellTab === t ? 'bg-[#14213D] text-[#C9A227]' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-2 text-xs">
                    {bellTab === 'alerts' && alerts.length === 0 && <p>No alerts.</p>}
                    {bellTab === 'activity' && activities.length === 0 && <p>No recent activity.</p>}
                    {bellTab === 'alerts'
                      ? alerts.map((a) => (
                          <div key={a.id} className="rounded-[8px] border border-[var(--divider)] p-2.5">
                            <div className="flex justify-between font-semibold">
                              <span className={a.level === 'warning' ? 'text-[#7A1F2B] admin-dark:text-amber-400' : 'text-[#C9A227]'}>{a.type}</span>
                              <span className="text-[var(--text-muted)]">{a.time}</span>
                            </div>
                            <p className="mt-0.5 text-[var(--text-secondary)]">{a.message}</p>
                          </div>
                        ))
                      : activities.slice(0, 6).map((act, idx) => (
                          <div key={idx} className="py-1.5 border-b border-[var(--divider)] last:border-0 flex justify-between gap-2">
                            <span className="truncate">{act.label}</span>
                            <span className="text-[var(--text-muted)] shrink-0">{act.time}</span>
                          </div>
                        ))}
                  </div>
                </div>
              )}
            </div>

            {/* Profile */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="h-9 rounded-[8px] border border-[var(--divider)] px-2.5 flex items-center gap-1.5 text-xs font-semibold hover:border-[#C9A227] cursor-pointer"
              >
                <span className="w-6 h-6 rounded-[4px] bg-[#14213D] text-[#C9A227] font-bold flex items-center justify-center text-[11px]">
                  KN
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-[calc(100%+8px)] w-52 rounded-[8px] border border-[var(--divider)] bg-[var(--vd-surface)] shadow-xl p-2 z-50 space-y-1 text-xs">
                  {activeTab === 'source_requests' && (
                    <button type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 hover:bg-black/5 cursor-pointer"
                      onClick={() => {
                        setProfileOpen(false);
                        document.getElementById('feed-suggestions')?.showModal();
                      }}>
                      <Inbox size={14} /> Feed Suggestions
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onToggleTheme?.();
                      setProfileOpen(false);
                    }}
                    className="w-full flex items-center gap-2 rounded-[8px] px-3 py-2 hover:bg-[#C9A227]/12 cursor-pointer"
                  >
                    {isDark ? <Sun className="w-3.5 h-3.5 text-[#C9A227]" /> : <Moon className="w-3.5 h-3.5" />}
                    <span>{isDark ? 'Ivory Light Mode' : 'Navy Dark Mode'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onExitToPublic}
                    className="w-full flex items-center gap-2 rounded-[8px] px-3 py-2 hover:bg-[#C9A227]/12 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 text-[#C9A227]" />
                    <span>Public Site</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full flex items-center gap-2 rounded-[8px] px-3 py-2 text-[#7A1F2B] admin-dark:text-rose-400 hover:bg-[#7A1F2B]/10 cursor-pointer font-semibold"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Log out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>

      {/* Ctrl+K Command Palette */}
      {cmdOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-20 p-4" onClick={() => setCmdOpen(false)}>
          <div className="w-full max-w-lg rounded-[8px] border border-[var(--divider)] bg-[var(--vd-surface)] shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-[var(--divider)] px-4 py-3">
              <Search className="w-4 h-4 text-[#C9A227]" />
              <input
                autoFocus
                type="search"
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Jump to page, article title, code, or category…"
                className="w-full bg-transparent text-sm outline-none"
              />
            </div>
            <div className="max-h-80 overflow-y-auto p-2 space-y-3 text-xs">
              <div>
                <p className="px-2 py-1 vd-label-sc">Pages</p>
                {cmdResults.pages.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(p.id);
                      setCmdOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-[8px] hover:bg-[#C9A227]/12 font-medium cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {cmdResults.articles.length > 0 && (
                <div>
                  <p className="px-2 py-1 vd-label-sc">Articles</p>
                  {cmdResults.articles.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        onSelectArticle?.(a);
                        setCmdOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-[8px] hover:bg-[#C9A227]/12 truncate cursor-pointer"
                    >
                      {a.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
