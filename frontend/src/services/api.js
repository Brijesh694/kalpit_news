const RAW_BASE = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
export const API_BASE = RAW_BASE;

export function apiUrl(path) {
  const clean = `/${String(path || '').replace(/^\/+/, '')}`;
  return `${API_BASE}${clean}`;
}

export class ApiError extends Error {
  constructor(message, status = 0, retryAfter = 0) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function requestJson(path, options = {}) {
  const res = await fetch(apiUrl(path), {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const retryAfter = Number(res.headers.get('Retry-After') || 0);
    const detail = Array.isArray(data.detail) ? data.detail[0]?.msg : data.detail;
    throw new ApiError(detail || data.message || `HTTP ${res.status}`, res.status, retryAfter);
  }
  return data;
}

export async function fetchFeed({ category, region, articleType, date, search, limit = 30, offset = 0, signal, cache = 'no-store' } = {}) {
  const params = new URLSearchParams();
  if (category && category !== 'All') params.set('category', category);
  if (region && region !== 'All') params.set('region', region);
  if (articleType && articleType !== 'All') params.set('article_type', articleType);
  if (date) params.set('date', date);
  if (search && search.trim()) params.set('search', search.trim());
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  return requestJson(`/api/v1/publish/feed?${params.toString()}`, { signal, cache });
}

export async function fetchArticleBySlug(slug, adminToken) {
  return requestJson(`/api/v1/articles/slug/${encodeURIComponent(slug)}`, adminToken ? {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${adminToken}` },
  } : undefined);
}

export async function submitArticleSourceRequest(articleCode, email) {
  return requestJson('/api/v1/source-requests', {
    method: 'POST',
    body: JSON.stringify({ article_code: articleCode, email }),
  });
}

export async function fetchPublishingStats() {
  return requestJson('/api/v1/publish/stats', { cache: 'no-store' });
}

export async function streamArticleGeneration(payload, token, onEvent, signal) {
  const response = await fetch(apiUrl('/api/v1/workflow/generate'), {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
    signal,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(typeof data.detail === 'string' ? data.detail : `Generation request failed (HTTP ${response.status}).`, response.status);
  }
  if (!response.body) throw new Error('Generation progress is unavailable.');

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  let completed = false;
  try {
    while (!completed) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += value;
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === 'done') completed = true;
        else onEvent(event);
      }
    }
    if (!completed) throw new Error('The generation connection ended before all briefs finished. Completed articles are saved.');
  } finally {
    reader.releaseLock();
  }
}

export async function fetchCategories() {
  return requestJson('/api/v1/topics/categories', { cache: 'no-store' });
}

export async function fetchSiteSettings() {
  return requestJson('/api/v1/site-settings', { cache: 'no-store' });
}

export async function likeArticle(id, action = 'like') {
  return requestJson(`/api/v1/engagement/articles/${id}/like`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
}

export async function shareArticle(id) {
  return requestJson(`/api/v1/engagement/articles/${id}/share`, { method: 'POST' });
}

export async function getArticleComments(id) {
  return requestJson(`/api/v1/engagement/articles/${id}/comments`, { cache: 'no-store' });
}

export async function postArticleComment(id, authorName, content) {
  return requestJson(`/api/v1/engagement/articles/${id}/comments`, {
    method: 'POST',
    body: JSON.stringify({ author_name: authorName, content }),
  });
}

export async function subscribeNewsletter(email) {
  return requestJson('/api/v1/newsletter/subscribe', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function sendFooterContactMail(email, message = '') {
  return subscribeNewsletter(email);
}

// Reader Auth
export async function getGoogleConfig() {
  return requestJson('/api/v1/auth/google/config', { cache: 'no-store' });
}

export async function loginWithGoogle(credential) {
  return requestJson('/api/v1/auth/google', {
    method: 'POST',
    credentials: 'include',
    body: JSON.stringify({ credential }),
  });
}

export async function sendReaderCode(email) {
  return requestJson('/api/v1/auth/email/send-code', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function verifyReaderCode(email, code) {
  return requestJson('/api/v1/auth/email/verify-code', {
    method: 'POST',
    credentials: 'include',
    body: JSON.stringify({ email, code }),
  });
}

export async function getReaderSession() {
  return requestJson('/api/v1/auth/reader/me', { credentials: 'include', cache: 'no-store' });
}

export async function logoutReader() {
  return requestJson('/api/v1/auth/reader/logout', { method: 'POST', credentials: 'include' });
}

// Admin Auth (15-day persistence)
const ADMIN_SESSION_KEY = 'kalpit_news_admin_session';
const ADMIN_TTL_MS = 15 * 24 * 60 * 60 * 1000;

export function getStoredAdminSession() {
  try {
    const raw = localStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.loginAt && Date.now() - Number(parsed.loginAt) < ADMIN_TTL_MS) return parsed;
    localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {}
  return null;
}

export async function getAuthLockoutStatus() {
  return requestJson('/api/v1/auth/lockout-status', { cache: 'no-store' });
}

export function requestAdminCode(identifier, new_user) {
  return requestJson('/api/v1/auth/admin-email/send', {
    method: 'POST', body: JSON.stringify({ identifier, new_user }),
  });
}

export function verifyAdminEmail(challenge_token, code) {
  return requestJson('/api/v1/auth/admin-email/verify', {
    method: 'POST', body: JSON.stringify({ challenge_token, code }),
  });
}

export async function loginAdmin(verification_token, username, password, full_name) {
  const data = await requestJson('/api/v1/auth/login', {
    method: 'POST', credentials: 'include',
    body: JSON.stringify({ verification_token, username, password, full_name }),
  });
  rememberAdminSession(data);
  return data;
}

function rememberAdminSession(data) {
  if (!data?.access_token) return;
  try {
    localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify({ ...data, loginAt: Date.now() }));
  } catch {}
}

export async function acceptAdminInvite(token, email) {
  const data = await requestJson('/api/v1/auth/invites/accept', {
    method: 'POST', credentials: 'include', body: JSON.stringify({ token, email }),
  });
  rememberAdminSession(data);
  return data;
}

export async function logoutAdmin() {
  try {
    localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {}
  await requestJson('/api/v1/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
}

export async function getAdminComments(token, { signal } = {}) {
  return requestJson('/api/v1/engagement/admin/comments', {
    credentials: 'include',
    cache: 'no-store',
    signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

export async function setCommentVisibility(id, isHidden, token) {
  return requestJson(`/api/v1/engagement/admin/comments/${id}/visibility`, {
    method: 'PATCH',
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: JSON.stringify({ is_hidden: Boolean(isHidden) }),
  });
}

export async function deleteAdminComment(id, token) {
  return requestJson(`/api/v1/engagement/admin/comments/${id}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

export async function getTrafficAnalytics(days = 30, limit = 100, token = null, { startDate, endDate } = {}) {
  const params = new URLSearchParams({ days, limit });
  if (startDate) params.set('start_date', startDate);
  if (endDate) params.set('end_date', endDate);
  return requestJson(`/api/v1/analytics/traffic?${params}`, {
    credentials: 'include',
    cache: 'no-store',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

export function trackVisit(payload) {
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {}
  let sid = null;
  try {
    sid = localStorage.getItem('kn_vid') || sessionStorage.getItem('kn_sid');
    if (!sid) {
      sid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    }
    try { localStorage.setItem('kn_vid', sid); } catch {}
    try { sessionStorage.setItem('kn_sid', sid); } catch {}
  } catch {}
  return fetch(apiUrl('/api/v1/analytics/track'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    keepalive: Boolean(payload?.is_heartbeat),
    body: JSON.stringify({ timezone: tz, session_id: sid, ...payload }),
  }).catch(() => {});
}
