import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, CloudRain, CloudSun, Moon, Snowflake, Sun, Sunset, X } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { activity } from '@/api/public';
import { IframePreviewModal } from '@/components/IframePreviewModal';
import { useLocalPrefStore } from '@/stores/useLocalPrefStore';
import { usePortalStore } from '@/stores/usePortalStore';
import type { NavSite, SoftwareApp } from '@/types/portal';
import { applySiteProfileHead } from '@/utils/head';
import { navigatePortal } from '@/utils/navigation';
import { PHASE_BACKGROUNDS, WEATHER_SKIES } from './environment';
import { StudioEngine } from './StudioEngine';
import {
  resolveTimePhase,
  type HoverInfo,
  type PanelZone,
  type StudioLiveData,
  type StudioZone,
  type TimeMode,
  type TimePhase,
  type WeatherKind,
} from './types';
import { StudioCallouts, type StudioCalloutsHandle } from './ui/StudioCallouts';
import { StudioDock } from './ui/StudioDock';
import { StudioHeader } from './ui/StudioHeader';
import { StudioPanel } from './ui/StudioPanel';
import { StudioTooltip } from './ui/StudioTooltip';

const CAT_MESSAGES = [
  (name: string) => `「${name}」发出了满足的呼噜声 ～`,
  (name: string) => `「${name}」伸了个大懒腰，尾巴轻轻晃了晃`,
  (name: string) => `「${name}」舒服地蹭了蹭地毯，欢迎来到工作室`,
  (name: string) => `「${name}」眨了眨眼，继续守护你的灵感桌`,
];

const DOG_MESSAGES = [
  '小狗开心地摇起了毛茸茸的尾巴！',
  '小狗歪着脑袋，好奇地看着你。',
  '摸摸小圆头，尾巴又摇起来了。',
];

export default function StudioPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const calloutsRef = useRef<StudioCalloutsHandle>(null);
  const engineRef = useRef<StudioEngine | null>(null);
  const reportedBrokenRef = useRef<Set<number>>(new Set());
  const userTouchedTimeRef = useRef(false);
  const userTouchedWeatherRef = useRef(false);
  const catMsgIdxRef = useRef(0);
  const dogMsgIdxRef = useRef(0);

  const { loading, error, settings, groups, sites, load } = usePortalStore();
  const networkMode = useLocalPrefStore((s) => s.networkMode);
  const setPreferredMode = useLocalPrefStore((s) => s.setPreferredMode);

  const [softwareList, setSoftwareList] = useState<SoftwareApp[]>([]);
  const [softwareLoading, setSoftwareLoading] = useState(true);
  const [softwareError, setSoftwareError] = useState<string | null>(null);
  const [softwareRetry, setSoftwareRetry] = useState(0);

  const [webglFailed, setWebglFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [modelProgress, setModelProgress] = useState(0);
  const [activePanel, setActivePanel] = useState<PanelZone | null>(null);
  const [windowControlsOpen, setWindowControlsOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);

  const [timeMode, setTimeMode] = useState<TimeMode>('day');
  const [phase, setPhase] = useState<TimePhase>(() => resolveTimePhase('day'));
  const [weather, setWeather] = useState<WeatherKind>('clear');
  const [audioPlaying, setAudioPlaying] = useState(false);

  const [iframeSite, setIframeSite] = useState<{ id: number; title: string; url: string } | null>(
    null,
  );

  const profile = settings.site_profile;
  const studioCfg = settings.studio_3d;
  const audioAllowed = studioCfg?.enableAudio ?? true;
  const catEnabled = studioCfg?.enableCat ?? true;
  const catName = studioCfg?.catName?.trim() || '橘子';

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    setSoftwareLoading(true);
    setSoftwareError(null);
    void (async () => {
      try {
        const res = await fetch('/api/public/software', { signal: controller.signal });
        if (!res.ok) throw new Error();
        const json = await res.json();
        if (json.code !== 0) throw new Error();
        setSoftwareList(json.data);
      } catch {
        if (!controller.signal.aborted) {
          setSoftwareError('软件列表加载失败');
        }
      } finally {
        if (!controller.signal.aborted) {
          setSoftwareLoading(false);
        }
      }
    })();
    return () => controller.abort();
  }, [softwareRetry]);

  useEffect(() => {
    const base = profile?.title;
    applySiteProfileHead(profile, base ? `3D 工作室 · ${base}` : '3D 工作室');
  }, [profile]);

  useEffect(() => {
    try {
      if (sessionStorage.getItem('nav-portal-viewed-v1')) return;
      sessionStorage.setItem('nav-portal-viewed-v1', '1');
    } catch {
      // Ignore restricted storage contexts
    }
    const timer = window.setTimeout(() => void activity('view').catch(() => {}), 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!studioCfg) return;
    if (!userTouchedTimeRef.current && studioCfg.timeMode) {
      setTimeMode(studioCfg.timeMode);
      setPhase(resolveTimePhase(studioCfg.timeMode));
    }
    if (!userTouchedWeatherRef.current && studioCfg.weather) {
      setWeather(studioCfg.weather);
    }
  }, [studioCfg]);

  const liveData = useMemo<StudioLiveData>(() => {
    const featured = sites.filter((s) => s.isFeatured);
    return {
      siteTitle: profile?.title || 'YUNZAI',
      sitesCount: sites.length,
      softwareCount: softwareList.length,
      totalDownloads: softwareList.reduce((sum, app) => sum + (app.totalDownloads || 0), 0),
      featuredTitles: (featured.length > 0 ? featured : sites).slice(0, 4).map((s) => s.title),
      softwareNames: softwareList.slice(0, 4).map((a) => a.name),
    };
  }, [profile?.title, sites, softwareList]);

  const handleToggleAudio = useCallback(() => {
    if (!audioAllowed || !engineRef.current) return;
    const next = !audioPlaying;
    const actual = engineRef.current.setAudioEnabled(next);
    setAudioPlaying(actual);
    if (actual) {
      toast.success('环境音效已开启 · 轻柔 Lo-Fi 与自然白噪音');
    } else {
      toast.info('环境音效已关闭');
    }
  }, [audioAllowed, audioPlaying]);

  const handleZoneSelectRef = useRef<(zone: StudioZone) => void>(() => {});
  handleZoneSelectRef.current = (zone: StudioZone) => {
    if (zone === 'cat') {
      engineRef.current?.petCat();
      const msgFn = CAT_MESSAGES[catMsgIdxRef.current % CAT_MESSAGES.length];
      catMsgIdxRef.current += 1;
      toast(msgFn(catName));
      return;
    }

    if (zone === 'dog') {
      engineRef.current?.petDog();
      const msg = DOG_MESSAGES[dogMsgIdxRef.current % DOG_MESSAGES.length];
      dogMsgIdxRef.current += 1;
      toast(msg);
      return;
    }

    if (zone === 'speaker') {
      if (!audioAllowed) {
        toast.info('站长已关闭环境音效功能');
        return;
      }
      handleToggleAudio();
      return;
    }

    if (zone === 'window') {
      setActivePanel(null);
      setWindowControlsOpen(true);
      setIsFocused(true);
      engineRef.current?.focusZone('window');
      return;
    }

    setWindowControlsOpen(false);
    setActivePanel(zone);
    setIsFocused(true);
    engineRef.current?.focusZone(zone);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const engine = new StudioEngine(
        canvas,
        {
          siteTitle: 'YUNZAI',
          sitesCount: 0,
          softwareCount: 0,
          totalDownloads: 0,
          featuredTitles: [],
          softwareNames: [],
        },
        {
          onSelectZone: (zone) => handleZoneSelectRef.current(zone),
          onHoverChange: (info) => setHoverInfo(info),
          onCalloutsUpdate: (next) => calloutsRef.current?.updatePositions(next),
          onPhaseChange: (nextPhase) => setPhase(nextPhase),
          onLoadError: () => setLoadFailed(true),
          onLoadProgress: (ratio) => setModelProgress(ratio),
        },
      );
      engineRef.current = engine;
      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    } catch {
      setWebglFailed(true);
      return undefined;
    }
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setTimeMode(timeMode);
    setPhase(resolveTimePhase(timeMode));
  }, [timeMode]);

  useEffect(() => {
    engineRef.current?.setWeather(weather);
  }, [weather]);

  useEffect(() => {
    engineRef.current?.setCatVisible(catEnabled);
  }, [catEnabled]);

  useEffect(() => {
    if (!audioAllowed && audioPlaying) {
      engineRef.current?.setAudioEnabled(false);
      setAudioPlaying(false);
    }
  }, [audioAllowed, audioPlaying]);

  useEffect(() => {
    engineRef.current?.updateLiveData(liveData);
  }, [liveData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        active?.isContentEditable ||
        activePanel !== null
      ) {
        return;
      }
      e.preventDefault();
      handleZoneSelectRef.current('keyboard');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel]);

  const handleCloseOverlays = useCallback(() => {
    setActivePanel(null);
    setWindowControlsOpen(false);
    setIsFocused(false);
    engineRef.current?.focusZone(null);
  }, []);

  const handleResetView = useCallback(() => {
    setActivePanel(null);
    setWindowControlsOpen(false);
    setIsFocused(false);
    engineRef.current?.resetView();
  }, []);

  const handleSwitchTo2D = useCallback(() => {
    setPreferredMode('2d');
    navigatePortal('/');
  }, [setPreferredMode]);

  const handleSelectTimeMode = useCallback((mode: TimeMode) => {
    userTouchedTimeRef.current = true;
    setTimeMode(mode);
  }, []);

  const handleSelectWeather = useCallback((w: WeatherKind) => {
    userTouchedWeatherRef.current = true;
    setWeather(w);
  }, []);

  const handleOpenSite = useCallback(
    (site: NavSite) => {
      void activity('open', site.id).catch(() => {});
      const hasIntranet = sites.some((s) => Boolean(s.intranetUrl));
      const targetUrl =
        hasIntranet && networkMode === 'intranet' && site.intranetUrl ? site.intranetUrl : site.url;

      if (site.openMode === 'iframe') {
        setIframeSite({ id: site.id, title: site.title, url: targetUrl });
        return;
      }
      if (site.openMode === 'current') {
        window.location.href = targetUrl;
        return;
      }
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    },
    [sites, networkMode],
  );

  const handleReportBroken = useCallback((site: { id: number; title: string }) => {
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
  }, []);

  const isNight = phase === 'night';

  return (
    <main
      className="fixed inset-0 overflow-hidden transition-[background] duration-700 select-none"
      style={{ background: PHASE_BACKGROUNDS[phase] }}
    >
      {(['rain', 'snow'] as const).map(kind => (
        <div
          key={kind}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-700 motion-reduce:transition-none"
          style={{ background: WEATHER_SKIES[kind][phase], opacity: weather === kind ? 1 : 0 }}
        />
      ))}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full touch-none"
        aria-label="拖动旋转 3D 工作室，滚轮缩放，点击悬浮标签或房间物品探索"
      />

      {/* Signature floating white callout pills with 0ms frame-locked DOM tracking */}
      <StudioCallouts
        ref={calloutsRef}
        phase={phase}
        softwareCount={softwareList.length}
        visible={!webglFailed && modelProgress >= 1 && !activePanel && !windowControlsOpen}
        onSelect={(zone) => handleZoneSelectRef.current(zone)}
      />

      {!webglFailed && !loadFailed && modelProgress < 1 && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-center gap-2.5">
          <div className="h-1.5 w-44 overflow-hidden rounded-full bg-white/55 shadow-xs backdrop-blur-sm">
            <div
              className="h-full rounded-full bg-[#67724d] transition-[width] duration-150"
              style={{ width: `${Math.max(12, Math.round(modelProgress * 100))}%` }}
            />
          </div>
          <p className={`text-xs font-medium ${isNight ? 'text-slate-200' : 'text-[#5b4638]'}`}>
            正在加载 3D 工作室场景 {Math.round(modelProgress * 100)}%
          </p>
        </div>
      )}

      <StudioHeader
        title={studioCfg?.tagline && studioCfg.tagline !== 'PERSONAL STUDIO' ? studioCfg.tagline : 'YUNZAI'}
        timeMode={timeMode}
        phase={phase}
        weather={weather}
        audioAllowed={audioAllowed}
        audioPlaying={audioPlaying}
        isFocused={isFocused}
        onSelectTimeMode={handleSelectTimeMode}
        onSelectWeather={handleSelectWeather}
        onToggleAudio={handleToggleAudio}
        onOpenPanel={(zone) => handleZoneSelectRef.current(zone)}
        onResetView={handleResetView}
        onSwitchTo2D={handleSwitchTo2D}
      />

      {/* Contextual hover tooltip for secondary props (avoid duplicating the 3 always-visible callouts) */}
      {!webglFailed &&
        !activePanel &&
        !windowControlsOpen &&
        hoverInfo &&
        hoverInfo.zone !== 'monitor' &&
        hoverInfo.zone !== 'laptop' &&
        hoverInfo.zone !== 'bookshelf' && <StudioTooltip hover={hoverInfo} phase={phase} />}

      {(webglFailed || loadFailed) && (
        <div className="fixed inset-0 z-20 flex items-center justify-center p-6">
          <div className="max-w-sm rounded-3xl border border-[#e8d5bb] bg-[#fffaf0]/95 p-7 text-center text-[#4f3427] shadow-xl">
            <h2 className="text-base font-bold">{loadFailed ? '工作室模型加载失败' : '当前设备暂不支持 WebGL 3D 渲染'}</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#7c5d4c]">
              你可以切换回轻量高速的 2D 导航模式，所有作品、资源导航与软件下载完全一致。
            </p>
            <button
              type="button"
              onClick={handleSwitchTo2D}
              className="mt-5 cursor-pointer rounded-full bg-[#67724d] px-5 py-2.5 text-xs font-semibold text-white hover:opacity-90"
            >
              切换回 2D 导航版
            </button>
          </div>
        </div>
      )}

      {/* Window Atmosphere Floating Popover */}
      {windowControlsOpen && !webglFailed && (
        <div className="fixed inset-x-0 bottom-24 z-30 flex justify-center px-4 md:bottom-32 md:justify-end md:pr-10">
          <div
            role="dialog"
            aria-label="百叶窗昼夜与天气控制"
            className={`w-full max-w-sm rounded-3xl border p-4 shadow-2xl backdrop-blur-xl ${
              isNight
                ? 'border-white/15 bg-slate-900/90 text-slate-100'
                : 'border-white/80 bg-[#fffaf3]/95 text-[#463a2f]'
            }`}
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">百叶窗 · 昼夜与天气</h3>
                <p className={`text-[11px] ${isNight ? 'text-slate-400' : 'text-[#846f5c]'}`}>
                  {weather === 'rain' ? '玻璃上挂着雨珠，窗外的山林笼在薄雾里。'
                    : weather === 'snow' ? '雪花随风飘落，远处的屋顶和松枝积了雪。'
                    : isNight ? '百叶窗外，星光点点。' : '阳光从百叶窗的缝隙照进工作室。'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseOverlays}
                aria-label="关闭窗口控制"
                className="flex size-7 cursor-pointer items-center justify-center rounded-full hover:bg-black/10"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['auto', '自动', Clock],
                    ['day', '白昼', Sun],
                    ['sunset', '黄昏', Sunset],
                    ['night', '夜晚', Moon],
                  ] as const
                ).map(([id, label, Icon]) => {
                  const active = timeMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectTimeMode(id)}
                      className={`flex cursor-pointer items-center justify-center gap-1 rounded-xl py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#67724d] text-white'
                          : isNight
                            ? 'bg-white/10 text-slate-200 hover:bg-white/18'
                            : 'bg-[#f1e5d6] text-[#554739] hover:bg-[#e6d7c4]'
                      }`}
                    >
                      <Icon className="size-3.5" />
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['clear', '晴朗微云', CloudSun],
                    ['rain', '细雨绵绵', CloudRain],
                    ['snow', '漫天飘雪', Snowflake],
                  ] as const
                ).map(([id, label, Icon]) => {
                  const active = weather === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectWeather(id)}
                      className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#67724d] text-white'
                          : isNight
                            ? 'bg-white/10 text-slate-200 hover:bg-white/18'
                            : 'bg-[#f1e5d6] text-[#554739] hover:bg-[#e6d7c4]'
                      }`}
                    >
                      <Icon className="size-3.5" />
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {!webglFailed && (
        <StudioDock
          phase={phase}
          activePanel={activePanel}
          isFocused={isFocused}
          githubUrl={profile?.github || undefined}
          onHomeClick={handleResetView}
          onSelectPanel={(zone) => handleZoneSelectRef.current(zone)}
        />
      )}

      <StudioPanel
        zone={activePanel}
        phase={phase}
        loading={loading}
        error={error}
        softwareLoading={softwareLoading}
        softwareError={softwareError}
        settings={settings}
        groups={groups}
        sites={sites}
        software={softwareList}
        onClose={handleCloseOverlays}
        onRetryBootstrap={() => void load()}
        onRetrySoftware={() => setSoftwareRetry((n) => n + 1)}
        onOpenSite={handleOpenSite}
        onReportBroken={handleReportBroken}
        onNavigateSoftwareList={() => navigatePortal('/software')}
        onSelectSoftwareDetail={(slug) => navigatePortal(`/software/${encodeURIComponent(slug)}`)}
        onSwitchTo2D={handleSwitchTo2D}
      />

      {iframeSite && (
        <IframePreviewModal
          title={iframeSite.title}
          url={iframeSite.url}
          onReportBroken={() => handleReportBroken(iframeSite)}
          onClose={() => setIframeSite(null)}
        />
      )}

      <Toaster position="top-center" theme={isNight ? 'dark' : 'light'} richColors />
    </main>
  );
}
