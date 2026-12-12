import React, { useState, useEffect } from 'react';
import {
  Bookmark,
  Calendar,
  Menu,
  Search,
  X,
  Sun,
  Moon,
  UserCircle
} from 'lucide-react';

const NAV_CATEGORIES = [
  'All',
  'India',
  'Gujarat',
  'World',
  'Business',
  'Tech',
  'Sports',
  'Entertainment',
  'Science',
  'Health'
];

export default function Navbar({
  selectedCategory = 'All',
  onSelectCategory,
  selectedDate = '',
  onSelectDate,
  searchQuery = '',
  setSearchQuery,
  onSearchSubmit,
  onGoHome,
  bookmarkCount = 0,
  onOpenBookmarks,
  reader = null,
  onOpenLogin,
  onLogoutReader,
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Light and Dark Mode
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('kalpit_news_theme') === 'dark'
      ? 'dark'
      : 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('kalpit_news_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((previousTheme) =>
      previousTheme === 'light' ? 'dark' : 'light'
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSearchSubmit?.();
  };

  const isLoggedIn = Boolean(
    reader && (reader.name || reader.email)
  );

  return (
    <header className="sticky top-0 z-40 w-full bg-[var(--kn-bg)]/95 backdrop-blur-md border-b border-[var(--kn-divider)]">

      {/* Top Bar */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">

        <div className="flex items-center gap-2 min-w-0">

          {/* Mobile Menu */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle categories menu"
            className="lg:hidden min-w-[36px] min-h-[40px] flex items-center justify-center rounded-[6px] border border-[var(--kn-divider)] text-[var(--kn-ink)] cursor-pointer"
          >
            {mobileOpen ? (
              <X className="w-5 h-5" />
            ) : (
              <Menu className="w-5 h-5" />
            )}
          </button>

          {/* Website Logo */}
          <button
            type="button"
            onClick={onGoHome}
            className="flex items-center cursor-pointer min-w-0"
            aria-label="Kalpit News Home"
          >
            <img
              src={
                theme === 'dark'
                  ? '/brand/logo-dark-transparent.svg'
                  : '/brand/logo-light.svg'
              }
              alt="Kalpit News"
              className="h-[26px] sm:h-[36px] w-auto object-contain"
            />
          </button>

        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">

          {/* Date Picker */}
          {onSelectDate && (
            <div className="hidden md:flex items-center gap-1 px-2.5 h-10 rounded-[6px] border border-[var(--kn-divider)] bg-[var(--kn-surface)]">

              <Calendar className="w-3.5 h-3.5 text-[var(--kn-blue)]" />

              <input
                type="date"
                aria-label="Filter news by date"
                value={selectedDate}
                onChange={(e) => onSelectDate(e.target.value)}
                className="bg-transparent text-xs font-medium text-[var(--kn-ink)] outline-none cursor-pointer"
              />

              {selectedDate && (
                <button
                  type="button"
                  onClick={() => onSelectDate('')}
                  aria-label="Clear date"
                  className="p-0.5 text-[var(--kn-muted)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

            </div>
          )}

          {/* Desktop Search */}
          {searchOpen ? (
            <form
              onSubmit={handleSubmit}
              className="hidden md:flex items-center gap-1.5"
            >
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search news..."
                autoFocus
                className="h-10 w-32 lg:w-56 px-3 rounded-[6px] border border-[var(--kn-divider)] bg-[var(--kn-surface)] text-[var(--kn-ink)] text-sm outline-none focus:border-[var(--kn-blue)]"
              />

              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery('');
                }}
                aria-label="Close search"
                className="w-10 h-10 flex items-center justify-center rounded-[6px] border border-[var(--kn-divider)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

            </form>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search news"
              title="Search news"
              className="w-9 sm:w-10 h-10 flex items-center justify-center rounded-[6px] border border-[var(--kn-divider)] text-[var(--kn-ink)] hover:border-[var(--kn-blue)] cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>
          )}

          {/* Light and Dark Mode Button */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            aria-label={
              theme === 'light'
                ? 'Switch to Dark Mode'
                : 'Switch to Light Mode'
            }
            title={
              theme === 'light'
                ? 'Switch to Dark Mode'
                : 'Switch to Light Mode'
            }
            className="kn-theme-toggle"
          >
            {theme === 'light' ? (
              <Moon className="w-5 h-5" />
            ) : (
              <Sun className="w-5 h-5" />
            )}
          </button>

          {/* Saved Articles */}
          <button
            type="button"
            onClick={onOpenBookmarks}
            aria-label="Saved articles"
            title="Saved articles"
            className="h-10 px-2 sm:px-3 rounded-[6px] border border-[var(--kn-divider)] text-xs font-semibold inline-flex items-center gap-1.5 hover:border-[var(--kn-blue)] cursor-pointer"
          >
            <Bookmark className="w-4 h-4 text-[var(--kn-blue)]" />

            <span className="hidden sm:inline">
              Saved
            </span>

            {bookmarkCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-[#0C399C] text-white text-[10px] font-bold tabular-nums">
                {bookmarkCount}
              </span>
            )}

          </button>

          {/* User Login - Icon Only */}
          <button
            type="button"
            onClick={
              isLoggedIn
                ? onLogoutReader
                : onOpenLogin
            }
            aria-label={
              isLoggedIn ? 'Sign out' : 'Sign in'
            }
            title={
              isLoggedIn
                ? `Signed in as ${reader.name || reader.email}. Click to sign out.`
                : 'Sign in'
            }
            className={`relative w-10 h-10 shrink-0 flex items-center justify-center rounded-[6px] cursor-pointer transition-colors ${
              isLoggedIn
                ? 'border border-[var(--kn-blue)] bg-[var(--kn-surface)] text-[var(--kn-blue)]'
                : 'bg-[#0C399C] text-white hover:bg-[#530080]'
            }`}
          >
            <UserCircle
              className="w-6 h-6"
              strokeWidth={1.8}
            />

            {/* Green Indicator After Login */}
            {isLoggedIn && (
              <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-green-500 border-2 border-[var(--kn-bg)]" />
            )}

          </button>

        </div>

      </div>

      {/* Mobile Search */}
      {searchOpen && (
        <form
          onSubmit={handleSubmit}
          className="md:hidden flex items-center gap-2 px-3 py-3 border-t border-[var(--kn-divider)]"
        >
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search news..."
            aria-label="Search news"
            className="flex-1 min-w-0 h-10 px-3 rounded-[6px] border border-[var(--kn-divider)] bg-[var(--kn-surface)] text-[var(--kn-ink)] text-sm outline-none"
          />

          <button
            type="submit"
            aria-label="Submit search"
            className="w-10 h-10 flex items-center justify-center rounded-[6px] bg-[#0C399C] text-white cursor-pointer"
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
            aria-label="Close search"
            className="w-10 h-10 flex items-center justify-center rounded-[6px] border border-[var(--kn-divider)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

        </form>
      )}

      {/* Desktop Category Navigation */}
      <nav
        aria-label="News categories"
        className="hidden lg:block border-t border-[var(--kn-divider)] bg-[var(--kn-surface)]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1 overflow-x-auto">

          {NAV_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;

            return (
              <button
                key={cat}
                type="button"
                onClick={() => onSelectCategory?.(cat)}
                className={`px-3.5 py-2.5 text-xs font-bold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--kn-blue)] text-[var(--kn-blue)]'
                    : 'border-transparent text-[var(--kn-muted)] hover:text-[var(--kn-ink)]'
                }`}
              >
                {cat === 'All' ? 'Top Stories' : cat}
              </button>
            );
          })}

        </div>
      </nav>

      {/* Mobile Category Navigation */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-[var(--kn-divider)] bg-[var(--kn-bg)] px-4 py-3 flex flex-wrap gap-2">

          {NAV_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;

            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  onSelectCategory?.(cat);
                  setMobileOpen(false);
                }}
                className={`px-3 py-2 rounded-[6px] text-xs font-bold cursor-pointer ${
                  active
                    ? 'bg-[#0C399C] text-white'
                    : 'bg-[var(--kn-surface)] border border-[var(--kn-divider)] text-[var(--kn-ink)]'
                }`}
              >
                {cat === 'All' ? 'Top Stories' : cat}
              </button>
            );
          })}

        </div>
      )}

    </header>
  );
}