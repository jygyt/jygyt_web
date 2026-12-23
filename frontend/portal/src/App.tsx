import { useEffect, useMemo, useState } from 'react';
import { Toaster } from 'sonner';
import { ClockWidget } from '@/components/ClockWidget';
import { GuestPrefsModal } from '@/components/GuestPrefsModal';
import { IframePreviewModal } from '@/components/IframePreviewModal';
import { SearchBar } from '@/components/SearchBar';
import { SideNav } from '@/components/SideNav';
import { SiteGrid } from '@/components/SiteGrid';
import { SoftwareDetailPage } from '@/components/SoftwareDetailPage';
import { SoftwareGrid } from '@/components/SoftwareGrid';
import { TopBarActions } from '@/components/TopBarActions';
import { WallpaperLayer } from '@/components/WallpaperLayer';
import { useLocalPrefStore } from '@/stores/useLocalPrefStore';
import { usePortalStore } from '@/stores/usePortalStore';
import type { NavSite } from '@/types/portal';

export function App() {
  const { loading, error, settings, groups, sites, software, activeGroupId, load, setActiveGroupId } =
    usePortalStore();

  const {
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

  const [prefsOpen, setPrefsOpen] = useState(false);
  const [iframeSite, setIframeSite] = useState<{ title: string; url: string } | null>(null);
  const slug = location.pathname.match(/^\/software\/([^/]+)\/?$/)?.[1];
  const selected = software.find((app) => app.slug === slug);

  const minimalMode = preferredMinimal && activeGroupId !== 'software';

  useEffect(() => {
    const syncView = () => setActiveGroupId(
      /^\/software\/?$/.test(location.pathname) ? 'software' : 'all',
    );
    syncView();
    window.addEventListener('popstate', syncView);
    void load();
    return () => window.removeEventListener('popstate', syncView);
  }, [load, setActiveGroupId]);

  const selectView = (view: typeof activeGroupId) => {
    const path = view === 'software' ? '/software' : '/';
    if (location.pathname !== path) history.pushState(null, '', path);
    setActiveGroupId(view);
  };

  const visibleSites = useMemo(() => {
    if (activeGroupId === 'all' || activeGroupId === 'software') return sites;
    return sites.filter((s) => s.groupId === activeGroupId);
  }, [activeGroupId, sites]);

  const theme = settings.default_theme;
  const clockCfg = settings.clock_config;
  const searchCfg = settings.search_config;
  const profile = settings.site_profile;

  const handleOpenSite = (site: NavSite) => {
    const targetUrl =
      networkMode === 'intranet' && site.intranetUrl ? site.intranetUrl : site.url;

    if (site.openMode === 'iframe') {
      setIframeSite({ title: site.title, url: targetUrl });
      return;
    }
    if (site.openMode === 'current') {
      window.location.href = targetUrl;
      return;
    }
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  };

  const wallpaper = (
    <WallpaperLayer
      wallpaperUrl={wallpaperOverride ?? theme?.wallpaperUrl ?? 'preset:dune'}
      blur={blurOverride ?? theme?.blur ?? 0}
      maskOpacity={maskOpacityOverride ?? theme?.maskOpacity ?? 0.34}
    />
  );

  if (slug) {
    return (
      <div className="relative flex min-h-screen flex-col">
        {wallpaper}
        {selected ? (
          <SoftwareDetailPage app={selected} />
        ) : (
          <main className="m-auto space-y-5 p-8 text-center text-white" role="status">
            <h1>{loading ? '正在加载软件…' : error ? '软件加载失败' : '软件不存在或已下架'}</h1>
            {error && <button className="block w-full" onClick={() => void load()}>重新加载</button>}
            <a className="inline-block text-emerald-300" href="/software">查看全部软件</a>
          </main>
        )}
        <Toaster position="bottom-right" theme="dark" richColors />
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col">
      {wallpaper}
      <TopBarActions
        softwareActive={activeGroupId === 'software' && !minimalMode}
        softwareCount={software.length}
        onToggleSoftware={() => {
          selectView(activeGroupId === 'software' ? 'all' : 'software');
        }}
        onOpenPrefs={() => setPrefsOpen(true)}
      />

      {!minimalMode && (
        <SideNav
          groups={groups}
          softwareCount={software.length}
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
          onToggleMinimal={() => {
            if (activeGroupId === 'software') {
              selectView('all');
              setMinimalMode(true);
            } else {
              toggleMinimalMode();
            }
          }}
        />

        <div className="mt-6 w-full">
          <SearchBar
            sites={sites}
            software={software}
            defaultEngineId={searchCfg?.defaultEngine ?? 'bing'}
            enableSuggest={searchCfg?.enableSuggest ?? true}
            enableLocalFilter={searchCfg?.enableLocalFilter ?? true}
            openInNewTab={searchCfg?.openInNewTab ?? true}
            onOpenSite={handleOpenSite}
            onSelectSoftware={(app) => location.assign(`/software/${encodeURIComponent(app.slug)}`)}
          />
        </div>

        {!minimalMode && (
          <section aria-label="作品与资源导航" className="mt-10 w-full">
            {activeGroupId === 'software' ? (
              <SoftwareGrid
                error={error}
                onRetry={() => void load()}
                loading={loading}
                software={software}
              />
            ) : (
              <SiteGrid
                loading={loading}
                error={error}
                showFeatured={activeGroupId === 'all'}
                sites={visibleSites}
                columns={theme?.columns ?? 6}
                iconSize={theme?.iconSize ?? 58}
                iconRadius={theme?.iconRadius ?? 16}
                networkMode={networkMode}
                onOpenSite={handleOpenSite}
                onRetry={() => void load()}
              />
            )}
          </section>
        )}
      </main>

      {(profile?.icp || profile?.footerNote) && (
        <footer className="hidden pb-4 text-center text-xs text-zinc-300/75 sm:block">
          <div className="flex items-center justify-center gap-3">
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
      )}

      <GuestPrefsModal open={prefsOpen} settings={settings} onClose={() => setPrefsOpen(false)} />

      {iframeSite && (
        <IframePreviewModal
          title={iframeSite.title}
          url={iframeSite.url}
          onClose={() => setIframeSite(null)}
        />
      )}

      <Toaster position="bottom-right" theme="dark" richColors />
    </div>
  );
}
