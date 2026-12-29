import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { activity } from '@/api/public';
import { ClockWidget } from '@/components/ClockWidget';
import { GuestPrefsModal } from '@/components/GuestPrefsModal';
import { IframePreviewModal } from '@/components/IframePreviewModal';
import { SearchBar } from '@/components/SearchBar';
import { SideNav } from '@/components/SideNav';
import { SiteGrid } from '@/components/SiteGrid';
import { SoftwareGrid } from '@/components/SoftwareGrid';
import { TopBarActions } from '@/components/TopBarActions';
import { WallpaperLayer } from '@/components/WallpaperLayer';
import { useLocalPrefStore } from '@/stores/useLocalPrefStore';
import { usePortalStore, type ActiveNavView } from '@/stores/usePortalStore';
import type { NavSite, SoftwareApp } from '@/types/portal';
import { applySiteProfileHead } from '@/utils/head';
import { navigatePortal, PORTAL_NAVIGATE_EVENT } from '@/utils/navigation';

const SoftwareDetailPage = lazy(async () => ({
  default: (await import('@/components/SoftwareDetailPage')).SoftwareDetailPage,
}));

type RouteMatch =
  | { kind: 'home' }
  | { kind: 'software_list' }
  | { kind: 'software_detail'; slug: string }
  | { kind: 'not_found' };

function parseRoute(pathname: string): RouteMatch {
  if (pathname === '/' || pathname === '') return { kind: 'home' };
  if (/^\/software\/?$/.test(pathname)) return { kind: 'software_list' };
  const detail = pathname.match(/^\/software\/([^/]+)\/?$/);
  if (detail) {
    try {
      return { kind: 'software_detail', slug: decodeURIComponent(detail[1]) };
    } catch {
      return { kind: 'software_detail', slug: detail[1] };
    }
  }
  return { kind: 'not_found' };
}

function parseCustomModules(raw?: string): Array<'intro' | 'sites' | 'software'> {
  const source = (raw || '介绍,作品,软件')
    .split(/[,，]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const out: Array<'intro' | 'sites' | 'software'> = [];
  for (const token of source) {
    const mapped =
      token === '介绍' || token === 'intro'
        ? 'intro'
        : token === '作品' || token === '导航' || token === 'sites'
          ? 'sites'
          : token === '软件' || token === 'software'
            ? 'software'
            : null;
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  return out.length > 0 ? out : ['sites'];
}

export function App() {
  const { loading, error, settings, groups, sites, activeGroupId, load, setActiveGroupId } =
    usePortalStore();

  const {
    preferredMode,
    setPreferredMode,
    minimalMode: preferredMinimal,
    setMinimalMode,
    toggleMinimalMode,
    networkMode,
    wallpaperOverride,
    blurOverride,
    maskOpacityOverride,
    showSecondsOverride,
    showLunarOverride,
  } = useLocalPrefStore();

  const [locationState, setLocationState] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
  }));
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [iframeSite, setIframeSite] = useState<{ id: number; title: string; url: string } | null>(
    null,
  );
  const [softwareList, setSoftwareList] = useState<SoftwareApp[]>([]);
  const [softwareBusy, setSoftwareBusy] = useState(true);
  const [softwareError, setSoftwareError] = useState<string | null>(null);
  const [detailApp, setDetailApp] = useState<SoftwareApp | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [retryList, setRetryList] = useState(0);
  const [retryDetail, setRetryDetail] = useState(0);

  const detailAppRef = useRef<SoftwareApp | null>(null);
  const detailLoadedRetryRef = useRef<number>(-1);
  const reportedBrokenRef = useRef<Set<number>>(new Set());

  const route = useMemo(() => parseRoute(locationState.pathname), [locationState.pathname]);
  const detailSlug = route.kind === 'software_detail' ? route.slug : null;

  const navigate = useCallback((nextUrl: string, replace = false) => {
    navigatePortal(nextUrl, replace);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const sync = () =>
      setLocationState({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    window.addEventListener('popstate', sync);
    window.addEventListener(PORTAL_NAVIGATE_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener(PORTAL_NAVIGATE_EVENT, sync);
    };
  }, []);

  // Honor backend defaultMode='3d' for first-time visitors on pure `/`
  useEffect(() => {
    if (loading || route.kind !== 'home') return;
    const sp = new URLSearchParams(locationState.search);
    if (sp.get('mode') === '2d') {
      setPreferredMode('2d');
      sp.delete('mode');
      const qs = sp.toString();
      navigatePortal(qs ? `/?${qs}` : '/', true);
      return;
    }
    if (
      !locationState.search &&
      preferredMode === null &&
      settings.studio_3d?.enabled !== false &&
      settings.studio_3d?.defaultMode === '3d'
    ) {
      navigatePortal('/3d', true);
    }
  }, [loading, route.kind, locationState.search, preferredMode, settings.studio_3d, setPreferredMode]);

  // Synchronize active view with URL route, query params, and configured homepage layout
  useEffect(() => {
    if (route.kind === 'software_list') {
      setActiveGroupId('software');
      return;
    }
    if (route.kind === 'home') {
      const sp = new URLSearchParams(locationState.search);
      const viewParam = sp.get('view');
      const groupParam = sp.get('group');
      const parsedGroup = groupParam ? Number(groupParam) : NaN;

      if (viewParam === 'all') {
        setActiveGroupId('all');
      } else if (Number.isInteger(parsedGroup) && parsedGroup > 0) {
        if (!loading && groups.length > 0 && !groups.some((g) => g.id === parsedGroup)) {
          window.history.replaceState(null, '', '/');
          setLocationState({ pathname: '/', search: '' });
          setActiveGroupId(settings.site_profile?.layout === 'software' ? 'software' : 'all');
        } else {
          setActiveGroupId(parsedGroup);
        }
      } else if (settings.site_profile?.layout === 'software') {
        setActiveGroupId('software');
      } else {
        setActiveGroupId('all');
      }
    }
  }, [
    route.kind,
    locationState.search,
    loading,
    groups,
    settings.site_profile?.layout,
    setActiveGroupId,
  ]);

  // Apply site head metadata when not on software detail page
  useEffect(() => {
    if (route.kind === 'software_detail') return;
    if (route.kind === 'software_list') {
      const base = settings.site_profile?.title;
      applySiteProfileHead(settings.site_profile, base ? `软件下载 · ${base}` : '软件下载');
    } else if (route.kind === 'not_found') {
      applySiteProfileHead(settings.site_profile, '页面不存在');
    } else {
      applySiteProfileHead(settings.site_profile);
    }
  }, [route.kind, settings.site_profile]);

  // Fetch software catalog list
  useEffect(() => {
    const controller = new AbortController();
    setSoftwareBusy(true);
    setSoftwareError(null);
    void (async () => {
      try {
        const response = await fetch('/api/public/software', { signal: controller.signal });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (result.code !== 0) throw new Error();
        setSoftwareList(result.data);
      } catch {
        if (!controller.signal.aborted) setSoftwareError('软件加载失败');
      } finally {
        if (!controller.signal.aborted) setSoftwareBusy(false);
      }
    })();
    return () => controller.abort();
  }, [retryList]);

  // Fetch software detail when visiting `/software/:slug` without flashing on legacy slug redirects
  useEffect(() => {
    if (!detailSlug) {
      detailAppRef.current = null;
      detailLoadedRetryRef.current = -1;
      setDetailApp(null);
      setDetailError(null);
      setDetailBusy(false);
      return;
    }
    if (
      detailAppRef.current?.slug === detailSlug &&
      detailLoadedRetryRef.current === retryDetail
    ) {
      return;
    }
    const controller = new AbortController();
    setDetailBusy(true);
    setDetailError(null);
    detailAppRef.current = null;
    setDetailApp(null);
    void (async () => {
      try {
        const response = await fetch(`/api/public/software/${encodeURIComponent(detailSlug)}`, {
          signal: controller.signal,
        });
        if (response.status === 404) {
          detailAppRef.current = null;
          setDetailApp(null);
          return;
        }
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (result.code !== 0) throw new Error();
        const loaded = result.data as SoftwareApp;
        detailAppRef.current = loaded;
        detailLoadedRetryRef.current = retryDetail;
        setDetailApp(loaded);
        if (loaded.slug !== detailSlug) {
          const canonical = `/software/${encodeURIComponent(loaded.slug)}`;
          window.history.replaceState(null, '', canonical);
          setLocationState({ pathname: canonical, search: '' });
        }
      } catch {
        if (!controller.signal.aborted) setDetailError('软件加载失败');
      } finally {
        if (!controller.signal.aborted) setDetailBusy(false);
      }
    })();
    return () => controller.abort();
  }, [detailSlug, retryDetail]);

  // Record one daily view per browser tab session
  useEffect(() => {
    try {
      if (sessionStorage.getItem('nav-portal-viewed-v1')) return;
      sessionStorage.setItem('nav-portal-viewed-v1', '1');
    } catch {
      // Ignore storage access errors in restricted privacy contexts
    }
    const timer = window.setTimeout(() => void activity('view').catch(() => {}), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const minimalMode = preferredMinimal && activeGroupId !== 'software';

  const selectView = (view: ActiveNavView) => {
    const isSoftwareDefault = settings.site_profile?.layout === 'software';
    const nextUrl =
      view === 'software'
        ? '/software'
        : typeof view === 'number'
          ? `/?group=${view}`
          : isSoftwareDefault
            ? '/?view=all'
            : '/';
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== nextUrl) {
      window.history.pushState(null, '', nextUrl);
      setLocationState({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    }
    setActiveGroupId(view);
  };

  const handleToggleMinimal = () => {
    if (activeGroupId === 'software') {
      selectView('all');
      setMinimalMode(true);
    } else {
      toggleMinimalMode();
    }
  };

  const visibleSites = useMemo(() => {
    if (activeGroupId === 'all' || activeGroupId === 'software') return sites;
    return sites.filter((s) => s.groupId === activeGroupId);
  }, [activeGroupId, sites]);

  const hasIntranet = useMemo(() => sites.some((s) => Boolean(s.intranetUrl)), [sites]);
  const effectiveNetworkMode = hasIntranet ? networkMode : 'public';

  const theme = settings.default_theme;
  const clockCfg = settings.clock_config;
  const searchCfg = settings.search_config;
  const profile = settings.site_profile;
  const layoutMode = profile?.layout ?? 'navigation';
  const customModules = useMemo(
    () => (layoutMode === 'custom' ? parseCustomModules(profile?.modules) : null),
    [layoutMode, profile?.modules],
  );

  const handleOpenSite = (site: NavSite) => {
    void activity('open', site.id).catch(() => {});
    const targetUrl =
      effectiveNetworkMode === 'intranet' && site.intranetUrl ? site.intranetUrl : site.url;

    if (site.openMode === 'iframe') {
      setIframeSite({ id: site.id, title: site.title, url: targetUrl });
      return;
    }
    if (site.openMode === 'current') {
      window.location.href = targetUrl;
      return;
    }
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  };

  const handleReportBroken = (site: { id: number; title: string }) => {
    if (reportedBrokenRef.current.has(site.id)) {
      toast.info(`已反馈过「${site.title}」，感谢提醒`);
      return;
    }
    reportedBrokenRef.current.add(site.id);
    void activity('broken', site.id)
      .then(() => toast.success(`已收到「${site.title}」的失效反馈，站长将在后台处理`))
      .catch(() => {
        reportedBrokenRef.current.delete(site.id);
        toast.error('反馈提交失败，请稍后重试');
      });
  };

  const wallpaper = (
    <WallpaperLayer
      wallpaperUrl={wallpaperOverride ?? theme?.wallpaperUrl ?? 'preset:dune'}
      blur={blurOverride ?? theme?.blur ?? 0}
      maskOpacity={maskOpacityOverride ?? theme?.maskOpacity ?? 0.34}
    />
  );

  const footer =
    (profile?.icp || profile?.footerNote) && (
      <footer className="px-4 pb-4 text-center text-xs text-zinc-300/75">
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          {profile.icp && (
            <a
              href="https://beian.miit.gov.cn/"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-white"
            >
              {profile.icp}
            </a>
          )}
          {profile.footerNote && <span>{profile.footerNote}</span>}
        </div>
      </footer>
    );

  if (route.kind === 'not_found') {
    return (
      <div className="relative flex min-h-screen flex-col">
        {wallpaper}
        <main className="m-auto flex max-w-sm flex-col items-center gap-4 px-6 text-center text-white">
          <div className="portal-glass-panel w-full space-y-3 rounded-2xl p-8">
            <p className="font-mono text-xs uppercase tracking-widest text-emerald-300">404</p>
            <h1 className="text-lg font-semibold">页面不存在</h1>
            <p className="text-xs text-zinc-300">你访问的地址未找到对应作品或软件。</p>
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-emerald-400"
              >
                返回首页
              </button>
              <button
                type="button"
                onClick={() => navigate('/software')}
                className="rounded-lg bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20"
              >
                软件下载
              </button>
            </div>
          </div>
        </main>
        {footer}
        <Toaster position="bottom-right" theme="dark" richColors />
      </div>
    );
  }

  if (route.kind === 'software_detail') {
    return (
      <div className="relative flex min-h-screen flex-col">
        {wallpaper}
        <div className="flex-1">
          {detailApp ? (
            <Suspense fallback={<p className="py-24 text-center text-sm text-white">加载详情…</p>}>
              <SoftwareDetailPage
                app={detailApp}
                profile={profile}
                onBack={() => navigate('/software')}
              />
            </Suspense>
          ) : (
            <main
              className="mx-auto flex max-w-md flex-col items-center justify-center px-6 py-28 text-center text-white"
              role="status"
            >
              <div className="portal-glass-panel w-full space-y-4 rounded-2xl p-8">
                <h1 className="text-base font-semibold">
                  {detailBusy
                    ? '正在加载软件…'
                    : detailError
                      ? '软件加载失败'
                      : '软件不存在或已下架'}
                </h1>
                <div className="flex items-center justify-center gap-3">
                  {detailError && (
                    <button
                      type="button"
                      onClick={() => setRetryDetail((n) => n + 1)}
                      className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-emerald-400"
                    >
                      重新加载
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigate('/software')}
                    className="rounded-lg bg-white/10 px-4 py-2 text-xs font-medium text-emerald-300 hover:bg-white/20"
                  >
                    查看全部软件
                  </button>
                </div>
              </div>
            </main>
          )}
        </div>
        {footer}
        <Toaster position="bottom-right" theme="dark" richColors />
      </div>
    );
  }

  const introBlock = (profile?.intro || (layoutMode === 'portfolio' && profile?.subtitle)) && (
    <section className="portal-glass mx-auto mb-8 w-full max-w-5xl rounded-2xl px-6 py-5 text-left">
      <h1 className="text-lg font-semibold text-white">{profile.title}</h1>
      {profile.subtitle && <p className="mt-1 text-xs text-emerald-200/90">{profile.subtitle}</p>}
      {profile.intro && (
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-zinc-200">
          {profile.intro}
        </p>
      )}
    </section>
  );

  const sitesBlock = (
    <SiteGrid
      loading={loading}
      error={error}
      showFeatured={activeGroupId === 'all'}
      sites={visibleSites}
      columns={theme?.columns ?? 6}
      iconSize={theme?.iconSize ?? 58}
      iconRadius={theme?.iconRadius ?? 16}
      networkMode={effectiveNetworkMode}
      onOpenSite={handleOpenSite}
      onReportBroken={handleReportBroken}
      onRetry={() => void load()}
    />
  );

  const softwareBlock = (
    <SoftwareGrid
      error={softwareError}
      onRetry={() => setRetryList((n) => n + 1)}
      loading={softwareBusy}
      software={softwareList}
      onSelectApp={(slug) => navigate(`/software/${encodeURIComponent(slug)}`)}
    />
  );

  return (
    <div className="relative flex min-h-screen flex-col">
      {wallpaper}
      <TopBarActions
        show3D={settings.studio_3d?.enabled !== false}
        softwareActive={activeGroupId === 'software' && !minimalMode}
        softwareCount={softwareList.length}
        hasIntranet={hasIntranet}
        minimalMode={minimalMode}
        onEnter3D={() => {
          setPreferredMode('3d');
          navigatePortal('/3d');
        }}
        onToggleMinimal={handleToggleMinimal}
        onToggleSoftware={() => {
          selectView(activeGroupId === 'software' ? 'all' : 'software');
        }}
        onOpenPrefs={() => setPrefsOpen(true)}
      />

      {!minimalMode && (
        <SideNav
          groups={groups}
          softwareCount={softwareList.length}
          activeGroupId={activeGroupId}
          autoHide={theme?.sidebarAutoHide ?? true}
          onSelect={selectView}
        />
      )}

      <main
        className={`mx-auto flex w-full max-w-6xl flex-1 flex-col items-center px-5 transition-all duration-200 ${
          minimalMode ? 'justify-center pb-16' : 'pt-14 pb-12 sm:pt-16'
        }`}
      >
        <ClockWidget
          visible={clockCfg?.visible ?? true}
          is24Hour={clockCfg?.is24Hour ?? true}
          showSeconds={showSecondsOverride ?? clockCfg?.showSeconds ?? true}
          showLunar={showLunarOverride ?? clockCfg?.showLunar ?? true}
          minimalMode={minimalMode}
          onToggleMinimal={handleToggleMinimal}
        />

        <div className="mt-6 w-full">
          <SearchBar
            sites={sites}
            software={softwareList}
            defaultEngineId={searchCfg?.defaultEngine ?? 'bing'}
            enableSuggest={searchCfg?.enableSuggest ?? true}
            enableLocalFilter={searchCfg?.enableLocalFilter ?? true}
            openInNewTab={searchCfg?.openInNewTab ?? true}
            onOpenSite={handleOpenSite}
            onSelectSoftware={(app) => navigate(`/software/${encodeURIComponent(app.slug)}`)}
          />
        </div>

        {!minimalMode && (
          <section aria-label="作品与资源导航" className="mt-10 w-full">
            {activeGroupId === 'software' ? (
              softwareBlock
            ) : activeGroupId === 'all' && customModules ? (
              <div className="space-y-10">
                {customModules.map((mod) => (
                  <div key={mod}>
                    {mod === 'intro' && introBlock}
                    {mod === 'sites' && sitesBlock}
                    {mod === 'software' && (
                      <div className="mx-auto max-w-5xl">
                        <h2 className="mb-5 flex items-center gap-2 text-sm font-semibold text-white">
                          <span className="h-4 w-1 rounded-full bg-emerald-300" />
                          软件下载
                        </h2>
                        {softwareBlock}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <>
                {activeGroupId === 'all' && layoutMode === 'portfolio' && introBlock}
                {sitesBlock}
              </>
            )}
          </section>
        )}
      </main>

      {footer}

      <GuestPrefsModal open={prefsOpen} settings={settings} onClose={() => setPrefsOpen(false)} />

      {iframeSite && (
        <IframePreviewModal
          title={iframeSite.title}
          url={iframeSite.url}
          onReportBroken={() => handleReportBroken(iframeSite)}
          onClose={() => setIframeSite(null)}
        />
      )}

      <Toaster position="bottom-right" theme="dark" richColors />
    </div>
  );
}
