import React, { useCallback, useEffect, useMemo, useState } from 'react';
import AdminShell from '../admin/AdminShell';
import DashboardPage from '../admin/pages/DashboardPage';
import ArticlesPage from '../admin/pages/ArticlesPage';
import GeneratePage from '../admin/pages/GeneratePage';
import CategoriesPage from '../admin/pages/CategoriesPage';
import MediaPage from '../admin/pages/MediaPage';
import PipelinePage from '../admin/pages/PipelinePage';
import AnalyticsPage from '../admin/pages/AnalyticsPage';
import SourceRequestsPage from '../admin/pages/SourceRequestsPage';
import SettingsPage from '../admin/pages/SettingsPage';
import UsersPage from '../admin/pages/UsersPage';
import BrandLoader from '../components/BrandLoader';
import { formatIstDate } from '../utils/formatters';
import {
  apiUrl,
  deleteAdminComment,
  getAdminComments,
  getTrafficAnalytics,
  setCommentVisibility,
  streamArticleGeneration,
} from '../services/api';

async function adminFetch(path, { method = 'GET', token = null, body = null, signal } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(apiUrl(path), {
    method,
    credentials: 'include',
    cache: 'no-store',
    signal,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.detail || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const ADMIN_TAB_ENDPOINTS = {
  categories: 'taxonomy',
  settings: 'platform-settings',
  users: 'users',
  source_requests: 'source-requests',
};

async function loadAdminArticles(token, { signal } = {}) {
  const limit = 500;
  const byId = new Map();
  let offset = 0;
  let page;
  do {
    page = await adminFetch(`/api/v1/articles?status=ALL&limit=${limit}&offset=${offset}`, { token, signal });
    for (const article of page.articles) byId.set(article.id, article);
    offset += page.articles.length;
  } while (page.articles.length > 0 && offset < page.total);
  return [...byId.values()];
}

export default function AdminPortal({ adminSession, onLockAdmin, onAuthExpired, onExitToUserPortal, onSelectArticle, categoryNames, onTaxonomyChange, siteSettings, onSiteSettingsChange }) {
  const token = adminSession?.access_token || adminSession?.token || null;
  const [activeTab, setActiveTab] = useState('dashboard');
  const [theme, setTheme] = useState(() => localStorage.getItem('kalpit_admin_theme') === 'dark' ? 'dark' : 'light');
  const [articles, setArticles] = useState([]);
  const [comments, setComments] = useState([]);
  const [trafficData, setTrafficData] = useState(null);
  const [serverHealth, setServerHealth] = useState(null);
  const [dashboardData, setDashboardData] = useState(null);
  const [dashboardError, setDashboardError] = useState(false);
  const [automationStatus, setAutomationStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [tabData, setTabData] = useState(null);
  const [toggling, setToggling] = useState(false);

  const isOwnerRole = ['OWNER', 'SUPER_ADMIN'].includes(String(adminSession?.role || '').toUpperCase());

  const loadUsersBundle = useCallback(async () => {
    const [users, history, invites] = await Promise.all([
      adminFetch('/api/v1/admin/users', { token }),
      adminFetch('/api/v1/admin/users/login-history', { token }),
      isOwnerRole
        ? adminFetch('/api/v1/admin/users/invites', { token }).catch(() => [])
        : Promise.resolve([]),
    ]);
    return { users, history, invites };
  }, [token, isOwnerRole]);

  useEffect(() => {
    const endpoint = ADMIN_TAB_ENDPOINTS[activeTab];
    if (!endpoint) return;
    let cancelled = false;
    setTabData(null);
    setNotice('');
    const tabRequest = activeTab === 'users'
      ? loadUsersBundle()
      : activeTab === 'source_requests'
        ? Promise.all([
            adminFetch(`/api/v1/admin/${endpoint}`, { token }),
            adminFetch('/api/v1/admin/article-source-requests', { token }),
          ]).then(([suggestions, inbox]) => ({ suggestions, inbox }))
        : adminFetch(`/api/v1/admin/${endpoint}`, { token });
    tabRequest
      .then((data) => { if (!cancelled) setTabData({ tab: activeTab, data }); })
      .catch((error) => {
        if (cancelled) return;
        if (error.status === 401) onAuthExpired?.();
        else {
          setTabData({ tab: activeTab, data: null });
          setNotice(error.message);
        }
      });
    return () => { cancelled = true; };
  }, [activeTab, token, onAuthExpired, loadUsersBundle]);

  const saveTabData = async (endpoint, method, body) => {
    setNotice('');
    try {
      return await adminFetch(`/api/v1/admin/${endpoint}`, { method, body, token });
    } catch (error) {
      if (error.status === 401) onAuthExpired?.();
      else setNotice(error.message);
      return null;
    }
  };

  const loadAll = useCallback(async (options = {}) => {
    const { silent = false, signal } = options || {};
    if (!silent) setLoading(true);
    try {
      const [artsRes, autoRes, cmtsRes] = await Promise.allSettled([
        loadAdminArticles(token, { signal }),
        adminFetch('/api/v1/automation/status', { token, signal }),
        getAdminComments(token, { signal }),
      ]);
      if (signal?.aborted) return;

      const failures = [artsRes, autoRes, cmtsRes].filter((result) => result.status === 'rejected');
      if (failures.some((result) => result.reason?.status === 401)) {
        onAuthExpired?.();
        return;
      }

      if (failures.length && !silent) {
        const failedSections = [artsRes, autoRes, cmtsRes]
          .map((result, index) => result.status === 'rejected' ? ['articles', 'automation status', 'comments'][index] : null)
          .filter(Boolean);
        setNotice(`Could not load ${failedSections.join(', ')}.`);
      }
      if (artsRes.status === 'fulfilled') setArticles(artsRes.value);

      if (autoRes.status === 'fulfilled') setAutomationStatus(autoRes.value);
      if (cmtsRes.status === 'fulfilled') setComments(Array.isArray(cmtsRes.value) ? cmtsRes.value : []);
    } finally {
      if (!silent && !signal?.aborted) setLoading(false);
    }
  }, [token, onAuthExpired]);

  useEffect(() => {
    let activeController = null;
    const run = (silent) => {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      loadAll({ silent, signal: controller.signal });
    };
    run(false);
    const refresh = () => {
      if (document.visibilityState === 'visible') run(true);
    };
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      activeController?.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loadAll]);

  const loadTraffic = useCallback(async () => {
    try {
      setTrafficData(await getTrafficAnalytics(30, 100, token));
    } catch (error) {
      if (error.status === 401) onAuthExpired?.();
      else setNotice(error.message);
    }
  }, [token, onAuthExpired]);

  useEffect(() => {
    if (activeTab !== 'dashboard') return;
    let stopped = false;
    async function refreshDashboard() {
      if (document.visibilityState !== 'visible') return;
      const results = await Promise.allSettled([
        adminFetch('/api/v1/health/admin', { token }),
        adminFetch('/api/v1/automation/status', { token }),
        adminFetch('/api/v1/analytics/dashboard', { token }),
      ]);
      if (stopped) return;
      const [health, automation, dashboard] = results;
      setServerHealth(health.status === 'fulfilled' ? health.value : null);
      if (automation.status === 'fulfilled') setAutomationStatus(automation.value);
      if (dashboard.status === 'fulfilled') setDashboardData(dashboard.value);
      setDashboardError(dashboard.status === 'rejected');
      if (results.some((result) => result.status === 'rejected' && result.reason.status === 401)) onAuthExpired?.();
    }
    refreshDashboard();
    loadTraffic();
    const timer = setInterval(() => {
      refreshDashboard();
      if (document.visibilityState === 'visible') loadTraffic();
    }, 30000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [activeTab, token, loadTraffic, onAuthExpired]);

  const runAction = async (action) => {
    setNotice('');
    try {
      await action();
      await loadAll();
      return true;
    } catch (error) {
      if (error.status === 401) onAuthExpired?.();
      else setNotice(error.message);
      return false;
    }
  };

  const updateArticle = (id, status, reason) => runAction(() => adminFetch(
    `/api/v1/articles/${id}/status`, { method: 'PATCH', token, body: { status, reason } },
  ));

  const editArticle = (id, action, body) => runAction(() => adminFetch(
    `/api/v1/admin/articles/${id}${action ? `/${action}` : ''}`,
    { method: action ? 'POST' : 'PATCH', token, body },
  ));

  const runPipelineAction = async (path, body) => {
    setToggling(true);
    try {
      return await runAction(() => adminFetch(path, { method: 'POST', token, body }));
    } finally {
      setToggling(false);
    }
  };

  const requestPipeline = useCallback(async (path, { method, body, signal } = {}) => {
    try {
      return await adminFetch(`/api/v1/admin/pipeline/${path}`, { method, body, token, signal });
    } catch (error) {
      if (error.status === 401) onAuthExpired?.();
      throw error;
    }
  }, [token, onAuthExpired]);

  const requestAnalytics = useCallback(async (view, range, signal) => {
    const params = new URLSearchParams({ days: range.days });
    if (range.startDate) params.set('start_date', range.startDate);
    if (range.endDate) params.set('end_date', range.endDate);
    try {
      return await adminFetch(`/api/v1/analytics/reports/${view}?${params}`, { token, signal });
    } catch (error) {
      if (error.status === 401) onAuthExpired?.();
      throw error;
    }
  }, [token, onAuthExpired]);

  const publishedToday = useMemo(() => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    return articles.filter((a) => {
      if (a.status !== 'PUBLISHED' || !a.published_at) return false;
      const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(a.published_at));
      return d === today;
    }).length;
  }, [articles]);

  return (
    <AdminShell
      branding={siteSettings?.general}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onExitToPublic={onExitToUserPortal}
      onLogout={onLockAdmin}
      adminTheme={theme}
      onToggleTheme={() => {
        const next = theme === 'dark' ? 'light' : 'dark';
        localStorage.setItem('kalpit_admin_theme', next);
        setTheme(next);
      }}
      publishedToday={publishedToday}
      dailyTarget={automationStatus?.daily_limit ?? 200}
      alerts={automationStatus?.last_error ? [{
        id: 'automation-error', type: 'Automation', level: 'warning', message: automationStatus.last_error,
        time: formatIstDate(automationStatus.last_run_at),
      }] : []}
      activities={automationStatus?.last_result ? [{
        label: automationStatus.last_result, time: formatIstDate(automationStatus.last_run_at),
      }] : []}
      articles={articles}
      categories={categoryNames}
      onSelectArticle={onSelectArticle}
    >
      {notice && <p role="alert" className="vd-card mb-4 p-3 text-sm">{notice}</p>}
      {loading && articles.length === 0 && ['dashboard', 'articles'].includes(activeTab) ? (
        <BrandLoader label="Loading Kalpit News Admin..." className="py-20" />
      ) : activeTab === 'dashboard' ? (
        <DashboardPage articles={articles} trafficData={trafficData} automationStatus={automationStatus} dailyTarget={automationStatus?.daily_limit ?? 200} serverHealth={serverHealth} dashboardData={dashboardData} dashboardError={dashboardError} />
      ) : activeTab === 'articles' ? (
        <ArticlesPage
          error={notice}
          articles={articles}
          categories={categoryNames}
          comments={comments}
          onPreviewArticle={onSelectArticle}
          onToggleStatus={updateArticle}
          onPublishArticle={(id) => updateArticle(id, 'PUBLISHED')}
          onBatchPublish={(ids) => runAction(() => adminFetch('/api/v1/publish/batch', {
            method: 'POST', token, body: { article_ids: ids },
          }))}
          onDeleteArticle={(id, reason) => runAction(() => adminFetch(`/api/v1/articles/${id}`, { method: 'DELETE', token, body: { reason } }))}
          onEditArticle={editArticle}
          onBulkEdit={(ids, action, fields) => runAction(async () => {
            for (let offset = 0; offset < ids.length; offset += 500) {
              await adminFetch('/api/v1/admin/articles/bulk-edit', {
                method: 'POST', token, body: { article_ids: ids.slice(offset, offset + 500), action, ...fields },
              });
            }
          })}
          onBulkImages={(ids) => runAction(async () => {
            let failed = 0;
            for (const id of ids) {
              try {
                await adminFetch(`/api/v1/admin/articles/${id}/image`, { method: 'POST', token, body: { mode: 'stock' } });
              } catch (error) {
                if (error.status === 401) throw error;
                failed += 1;
              }
            }
            if (failed) {
              await loadAll();
              throw new Error(`Could not refresh ${failed} of ${ids.length} images.`);
            }
          })}
          onToggleCommentVisibility={(id, hide) => runAction(() => setCommentVisibility(id, hide, token))}
          onDeleteComment={(id) => runAction(() => deleteAdminComment(id, token))}
          onRefresh={loadAll}
        />
      ) : activeTab === 'generate' ? (
        <GeneratePage
          categories={categoryNames}
          languages={siteSettings?.languages?.enabled}
          onGenerate={async (payload, onEvent, signal) => {
            try {
              await streamArticleGeneration(payload, token, onEvent, signal);
            } catch (error) {
              if (error.status === 401) onAuthExpired?.();
              throw error;
            } finally {
              if (!signal.aborted) loadAll();
            }
          }}
          onPublish={(id) => updateArticle(id, 'PUBLISHED')}
        />
      ) : activeTab === 'media' ? (
        <MediaPage articles={articles} onSave={(id, action, body) => runAction(() => adminFetch(
          `/api/v1/admin/media/${id}/${action}`, { method: action === 'replace' ? 'POST' : 'PATCH', token, body },
        ))} error={notice} />
      ) : activeTab === 'pipeline' ? (
        <PipelinePage
          categories={categoryNames}
          onRequest={requestPipeline}
          automationStatus={automationStatus}
          toggling={toggling}
          onStartAutomation={() => runPipelineAction('/api/v1/automation/start', { interval_seconds: automationStatus?.interval_seconds ?? 300 })}
          onStopAutomation={() => runPipelineAction('/api/v1/automation/stop')}
          onTriggerSingle={() => runPipelineAction('/api/v1/workflow/run', {})}
        />
      ) : activeTab === 'analytics' ? (
        <AnalyticsPage onRequest={requestAnalytics} />
      ) : tabData?.tab !== activeTab ? (
        <BrandLoader label="Loading admin data..." />
      ) : tabData.data == null ? null : activeTab === 'categories' ? (
        <CategoriesPage taxonomy={tabData.data} onChange={async (path, method, body) => {
          setNotice('');
          try {
            await adminFetch(`/api/v1/admin/taxonomy/${path}`, { method, token, body });
            const data = await adminFetch('/api/v1/admin/taxonomy', { token });
            setTabData((current) => current?.tab === 'categories' ? { tab: 'categories', data } : current);
            await Promise.all([onTaxonomyChange(), loadAll()]);
            return true;
          } catch (error) {
            if (error.status === 401) onAuthExpired?.();
            else setNotice(error.message);
            return false;
          }
        }} />
      ) : activeTab === 'source_requests' ? (
        <SourceRequestsPage items={tabData.data.suggestions} inbox={tabData.data.inbox}
          canResolve={['SUPER_ADMIN', 'OWNER', 'EDITOR'].includes(adminSession?.role?.toUpperCase())}
          articles={articles}
          onRefresh={async () => {
            const inbox = await saveTabData('article-source-requests', 'GET');
            if (inbox) setTabData(current => current?.tab === 'source_requests'
              ? { ...current, data: { ...current.data, inbox } } : current);
          }}
          onCreate={async body => {
            const item = await saveTabData('article-source-requests', 'POST', body);
            if (item) setTabData(current => current?.tab === 'source_requests'
              ? { ...current, data: { ...current.data, inbox: [item, ...current.data.inbox] } } : current);
            return item;
          }}
          onResolve={async (id, action, body) => {
          const item = await saveTabData(`article-source-requests/${id}/${action}`, 'POST', body);
          if (item) setTabData((current) => current?.tab === 'source_requests'
            ? { ...current, data: { ...current.data, inbox: current.data.inbox.map((row) => row.id === item.id ? item : row) } }
            : current);
          return Boolean(item);
        }} onAdd={async (url) => {
          const item = await saveTabData('source-requests', 'POST', { url });
          if (item) setTabData((current) => current?.tab === 'source_requests'
            ? { ...current, data: { ...current.data, suggestions: [item, ...current.data.suggestions] } }
            : current);
          return Boolean(item);
        }} />
      ) : activeTab === 'settings' ? (
        <SettingsPage settings={tabData.data}
          onTestSmtp={() => saveTabData('platform-settings/smtp-test', 'POST')}
          onSave={async (section, settings) => {
            const saved = await saveTabData(`platform-settings/${section}`, 'PUT', settings);
            if (!saved) return false;
            const refreshed = await saveTabData('platform-settings', 'GET');
            if (refreshed) setTabData((current) => current?.tab === 'settings' ? { ...current, data: refreshed } : current);
            if (section === 'publishing') setAutomationStatus((current) => current ? { ...current, ...saved } : current);
            await onSiteSettingsChange?.().catch(() => {});
            return true;
          }} />
      ) : (
        <UsersPage
          data={tabData.data}
          currentRole={adminSession?.role}
          onRefresh={async () => {
            try {
              const data = await loadUsersBundle();
              setTabData((current) => current?.tab === 'users' ? { tab: 'users', data } : current);
            } catch (error) {
              if (error.status === 401) onAuthExpired?.();
              else setNotice(error.message);
            }
          }}
          onInvite={async (email, role) => {
            const res = await saveTabData('users/invites', 'POST', { email, role });
            if (res) {
              const data = await loadUsersBundle();
              setTabData((current) => current?.tab === 'users' ? { tab: 'users', data } : current);
            }
            return res;
          }}
          onRevokeInvite={async (id) => {
            const res = await saveTabData(`users/invites/${id}`, 'DELETE');
            if (res) {
              const data = await loadUsersBundle();
              setTabData((current) => current?.tab === 'users' ? { tab: 'users', data } : current);
            }
            return Boolean(res);
          }}
          onUpdateRole={async (id, role) => {
            const res = await saveTabData(`users/${id}/role`, 'PATCH', { role });
            if (res) {
              const data = await loadUsersBundle();
              setTabData((current) => current?.tab === 'users' ? { tab: 'users', data } : current);
            }
            return Boolean(res);
          }}
          onToggleStatus={async (id, is_active) => {
            const res = await saveTabData(`users/${id}/status`, 'PATCH', { is_active });
            if (res) {
              const data = await loadUsersBundle();
              setTabData((current) => current?.tab === 'users' ? { tab: 'users', data } : current);
            }
            return Boolean(res);
          }}
          onSetupTotp={() => saveTabData('users/totp/setup', 'POST')}
          onEnableTotp={async (code) => {
            const res = await saveTabData('users/totp/enable', 'POST', { code });
            if (res) {
              const data = await loadUsersBundle();
              setTabData((current) => current?.tab === 'users' ? { tab: 'users', data } : current);
            }
            return Boolean(res);
          }}
          onResetTotp={async (id) => {
            const res = await saveTabData(`users/${id}/totp/reset`, 'POST');
            if (res) {
              const data = await loadUsersBundle();
              setTabData((current) => current?.tab === 'users' ? { tab: 'users', data } : current);
            }
            return Boolean(res);
          }}
        />
      )}
    </AdminShell>
  );
}
