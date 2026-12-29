import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Flag,
  Github,
  Globe,
  Layers,
  Mail,
  Network,
  Package,
  Search as SearchIcon,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { SearchBar } from '@/components/SearchBar';
import { useLocalPrefStore } from '@/stores/useLocalPrefStore';
import type { NavGroup, NavSite, PortalSettings, SoftwareApp } from '@/types/portal';
import { pickFallbackColor, resolveLucideIcon } from '@/utils/iconFallback';
import { formatFileSize, pickRecommendedRelease, PLATFORM_LABELS } from '@/utils/releases';
import type { PanelZone, TimePhase } from '../types';

interface StudioPanelProps {
  zone: PanelZone | null;
  phase: TimePhase;
  loading: boolean;
  error: string | null;
  softwareLoading: boolean;
  softwareError: string | null;
  settings: PortalSettings;
  groups: NavGroup[];
  sites: NavSite[];
  software: SoftwareApp[];
  onClose: () => void;
  onRetryBootstrap: () => void;
  onRetrySoftware: () => void;
  onOpenSite: (site: NavSite) => void;
  onReportBroken: (site: { id: number; title: string }) => void;
  onNavigateSoftwareList: () => void;
  onSelectSoftwareDetail: (slug: string) => void;
  onSwitchTo2D: () => void;
}

const PANEL_HEADERS: Record<PanelZone, { title: string; subtitle: string }> = {
  monitor: { title: '我的作品集', subtitle: '桌面双屏实时同步的个人作品与项目' },
  laptop: { title: '软件发布与下载', subtitle: '跨平台安装包与最新版本同步中心' },
  bookshelf: { title: '精选资源导航', subtitle: '按后台分类整理的效率工具与文档书架' },
  phone: { title: '我的移动 App', subtitle: 'Android / iOS 客户端与随身工具' },
  keyboard: { title: '全站聚合搜索', subtitle: '即时检索站内作品、软件与外部搜索引擎' },
  frame: { title: '关于我与工作室', subtitle: '个人经历、项目概览与技术足迹' },
  card: { title: '桌面名片与联系', subtitle: '欢迎交流技术、开源与合作机会' },
};

function ItemAvatar({
  iconType,
  iconValue,
  iconBg,
  label,
}: {
  iconType: 'image' | 'text' | 'lucide';
  iconValue: string;
  iconBg: string;
  label: string;
}) {
  const [imgErr, setImgErr] = useState(false);
  useEffect(() => {
    setImgErr(false);
  }, [iconValue]);

  const Icon = resolveLucideIcon(iconValue);
  const showImg = iconType === 'image' && iconValue && !imgErr;

  return (
    <span
      className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl text-white shadow-xs"
      style={{
        backgroundColor: showImg ? 'rgba(0,0,0,0.08)' : iconBg || pickFallbackColor(label),
      }}
    >
      {showImg ? (
        <img
          src={iconValue}
          alt=""
          onError={() => setImgErr(true)}
          className="size-8 object-contain"
        />
      ) : iconType === 'lucide' ? (
        <Icon className="size-5" />
      ) : (
        <span className="text-sm font-semibold">{(iconValue || label).slice(0, 2)}</span>
      )}
    </span>
  );
}

export function StudioPanel({
  zone,
  phase,
  loading,
  error,
  softwareLoading,
  softwareError,
  settings,
  groups,
  sites,
  software,
  onClose,
  onRetryBootstrap,
  onRetrySoftware,
  onOpenSite,
  onReportBroken,
  onNavigateSoftwareList,
  onSelectSoftwareDetail,
  onSwitchTo2D,
}: StudioPanelProps) {
  const networkMode = useLocalPrefStore((s) => s.networkMode);
  const toggleNetworkMode = useLocalPrefStore((s) => s.toggleNetworkMode);

  const [worksTab, setWorksTab] = useState<'featured' | 'all'>('featured');
  const [selectedGroupId, setSelectedGroupId] = useState<number | 'all'>('all');
  const [siteQuery, setSiteQuery] = useState('');
  const [swQuery, setSwQuery] = useState('');
  const [swPlatform, setSwPlatform] = useState('');
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Reset local filters when opening a different zone
  useEffect(() => {
    setSiteQuery('');
    setSwQuery('');
    setSwPlatform('');
    setCopiedEmail(false);
  }, [zone]);

  // Escape key closes panel
  useEffect(() => {
    if (!zone) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zone, onClose]);

  const hasIntranet = useMemo(() => sites.some((s) => Boolean(s.intranetUrl)), [sites]);
  const featuredSites = useMemo(() => sites.filter((s) => s.isFeatured), [sites]);

  const worksList = useMemo(() => {
    if (worksTab === 'featured' && featuredSites.length > 0) return featuredSites;
    return sites;
  }, [worksTab, featuredSites, sites]);

  const bookshelfSites = useMemo(() => {
    const kw = siteQuery.trim().toLowerCase();
    return sites.filter((s) => {
      if (selectedGroupId !== 'all' && s.groupId !== selectedGroupId) return false;
      if (!kw) return true;
      return (
        s.title.toLowerCase().includes(kw) ||
        s.description.toLowerCase().includes(kw) ||
        s.tags.some((t) => t.toLowerCase().includes(kw))
      );
    });
  }, [sites, selectedGroupId, siteQuery]);

  const filteredSoftware = useMemo(() => {
    const kw = swQuery.trim().toLowerCase();
    return software.filter((app) => {
      if (
        swPlatform &&
        !app.releases.some((r) => r.platform === swPlatform || r.platform === 'all')
      ) {
        return false;
      }
      if (!kw) return true;
      return [app.name, app.summary, app.slug, ...app.tags].join(' ').toLowerCase().includes(kw);
    });
  }, [software, swQuery, swPlatform]);

  const mobileApps = useMemo(
    () =>
      software.filter((app) =>
        app.releases.some((r) => r.platform === 'android' || r.platform === 'ios'),
      ),
    [software],
  );

  const totalDownloads = useMemo(
    () => software.reduce((sum, app) => sum + (app.totalDownloads || 0), 0),
    [software],
  );

  if (!zone) return null;

  const isNight = phase === 'night';
  const profile = settings.site_profile;
  const searchCfg = settings.search_config;
  const header = PANEL_HEADERS[zone];

  const surfaceCls = isNight
    ? 'border-white/15 bg-[#151c2e]/95 text-slate-100'
    : 'border-[#e8d5bb] bg-[#fffaf0]/96 text-[#4f3427]';
  const mutedCls = isNight ? 'text-slate-400' : 'text-[#84624f]';
  const cardCls = isNight
    ? 'border-white/10 bg-white/[0.05] hover:bg-white/[0.09]'
    : 'border-[#eadac2] bg-white/80 hover:bg-white';
  const inputCls = isNight
    ? 'border-white/15 bg-white/8 text-slate-100 placeholder:text-slate-400'
    : 'border-[#e4d2b8] bg-white text-[#4f3427] placeholder:text-[#9c7d6b]';
  const chipCls = (active: boolean) =>
    active
      ? 'bg-[#5a7056] text-white'
      : isNight
        ? 'bg-white/10 text-slate-200 hover:bg-white/18'
        : 'bg-[#f1e5d2] text-[#664636] hover:bg-[#e7d7bf]';

  const handleCopyEmail = async () => {
    if (!profile?.email) return;
    try {
      await navigator.clipboard.writeText(profile.email);
      setCopiedEmail(true);
      toast.success(`已复制邮箱：${profile.email}`);
      window.setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/30 p-3 backdrop-blur-[2px] sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={header.title}
        className={`flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border shadow-2xl ${surfaceCls}`}
      >
        <div
          className={`flex items-start justify-between gap-4 border-b px-5 py-4 sm:px-6 ${
            isNight ? 'border-white/10' : 'border-[#ecdcc4]'
          }`}
        >
          <div className="min-w-0">
            <h2 className="text-lg font-bold leading-tight">{header.title}</h2>
            <p className={`mt-0.5 text-xs ${mutedCls}`}>{header.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭面板"
            className={`flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors ${
              isNight ? 'hover:bg-white/10' : 'hover:bg-black/8'
            }`}
          >
            <X className="size-4" />
          </button>
        </div>

        <div
          className={`flex-1 px-5 py-4 sm:px-6 ${
            zone === 'keyboard' ? 'min-h-[360px] overflow-visible' : 'overflow-y-auto'
          }`}
        >
          {/* 1. MONITOR: Portfolio / Featured Works */}
          {zone === 'monitor' && (
            <div className="space-y-4">
              {featuredSites.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setWorksTab('featured')}
                      className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${chipCls(worksTab === 'featured')}`}
                    >
                      精选推荐 ({featuredSites.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setWorksTab('all')}
                      className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${chipCls(worksTab === 'all')}`}
                    >
                      全部作品 ({sites.length})
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={onSwitchTo2D}
                    className={`cursor-pointer text-xs underline-offset-2 hover:underline ${mutedCls}`}
                  >
                    在 2D 网格查看 →
                  </button>
                </div>
              )}

              {loading ? (
                <div className="space-y-2.5">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className={`h-20 animate-pulse rounded-2xl ${isNight ? 'bg-white/8' : 'bg-black/6'}`}
                    />
                  ))}
                </div>
              ) : error ? (
                <div className="py-8 text-center">
                  <p className={`text-sm ${mutedCls}`}>{error}</p>
                  <button
                    type="button"
                    onClick={onRetryBootstrap}
                    className="mt-3 rounded-xl bg-[#5a7056] px-4 py-2 text-xs font-medium text-white hover:opacity-90"
                  >
                    重新加载
                  </button>
                </div>
              ) : worksList.length === 0 ? (
                <p className={`py-8 text-center text-sm ${mutedCls}`}>暂无已发布的作品条目</p>
              ) : (
                <div className="space-y-2.5">
                  {worksList.map((site) => (
                    <article
                      key={site.id}
                      className={`group flex items-start gap-3.5 rounded-2xl border p-3.5 transition-colors ${cardCls}`}
                    >
                      <ItemAvatar
                        iconType={site.iconType}
                        iconValue={site.iconValue}
                        iconBg={site.iconBg}
                        label={site.title}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenSite(site)}
                            className="cursor-pointer truncate text-left text-sm font-semibold hover:underline"
                          >
                            {site.title}
                          </button>
                          {site.isFeatured && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-300">
                              <Sparkles className="size-2.5" />
                              精选
                            </span>
                          )}
                          {site.enableHealthCheck && site.healthStatus !== 'unknown' && (
                            <span
                              title={
                                site.healthStatus === 'up'
                                  ? `在线${site.latencyMs ? ` · ${site.latencyMs}ms` : ''}`
                                  : '访问异常'
                              }
                              className={`size-2 rounded-full ${
                                site.healthStatus === 'up' ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                            />
                          )}
                        </div>
                        {site.description && (
                          <p className={`mt-1 line-clamp-2 text-xs leading-relaxed ${mutedCls}`}>
                            {site.description}
                          </p>
                        )}
                        {site.tags.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {site.tags.slice(0, 4).map((tag) => (
                              <span
                                key={tag}
                                className={`rounded-full px-2 py-0.5 text-[10px] ${
                                  isNight ? 'bg-white/10 text-slate-300' : 'bg-[#f4e9d8] text-[#7a5846]'
                                }`}
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {site.repoUrl && (
                          <a
                            href={site.repoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="源码仓库"
                            className={`flex size-8 items-center justify-center rounded-xl transition-colors ${
                              isNight ? 'hover:bg-white/12' : 'hover:bg-black/6'
                            }`}
                          >
                            <Github className="size-4" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenSite(site)}
                          title="访问作品"
                          className="flex size-8 cursor-pointer items-center justify-center rounded-xl bg-[#5a7056] text-white transition-opacity hover:opacity-90"
                        >
                          <ExternalLink className="size-3.5" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 2. LAPTOP: Software Releases & Downloads */}
          {zone === 'laptop' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[160px] flex-1">
                  <SearchIcon className={`pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 ${mutedCls}`} />
                  <input
                    type="text"
                    value={swQuery}
                    onChange={(e) => setSwQuery(e.target.value)}
                    placeholder="搜索软件名或标签…"
                    className={`h-9 w-full rounded-xl border pl-8 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#5a7056] ${inputCls}`}
                  />
                </div>
                <select
                  aria-label="按系统筛选"
                  value={swPlatform}
                  onChange={(e) => setSwPlatform(e.target.value)}
                  className={`h-9 rounded-xl border px-3 py-1.5 text-xs leading-normal focus:outline-none focus:ring-2 focus:ring-[#5a7056] ${
                    isNight
                      ? 'border-white/15 bg-[#1d263b] text-slate-100'
                      : 'border-[#e4d2b8] bg-white text-[#4f3427]'
                  }`}
                >
                  <option value="">全部平台</option>
                  {Object.entries(PLATFORM_LABELS)
                    .filter(([k]) => k !== 'all')
                    .map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={onNavigateSoftwareList}
                  className={`h-9 cursor-pointer rounded-xl border px-3 text-xs font-medium transition-colors ${cardCls}`}
                >
                  完整列表 →
                </button>
              </div>

              {softwareLoading ? (
                <div className="space-y-2.5">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className={`h-24 animate-pulse rounded-2xl ${isNight ? 'bg-white/8' : 'bg-black/6'}`}
                    />
                  ))}
                </div>
              ) : softwareError ? (
                <div className="py-8 text-center">
                  <p className={`text-sm ${mutedCls}`}>{softwareError}</p>
                  <button
                    type="button"
                    onClick={onRetrySoftware}
                    className="mt-3 rounded-xl bg-[#5a7056] px-4 py-2 text-xs font-medium text-white"
                  >
                    重新加载
                  </button>
                </div>
              ) : filteredSoftware.length === 0 ? (
                <div className="py-10 text-center">
                  <Package className={`mx-auto size-8 ${mutedCls}`} />
                  <p className={`mt-2 text-sm ${mutedCls}`}>
                    {software.length === 0 ? '暂未发布软件版本' : '没有符合筛选条件的软件'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredSoftware.map((app) => {
                    const rec =
                      pickRecommendedRelease(app, swPlatform || undefined) ??
                      app.releases.find((r) => r.isLatest) ??
                      app.releases[0] ??
                      null;
                    return (
                      <article
                        key={app.id}
                        className={`rounded-2xl border p-4 transition-colors ${cardCls}`}
                      >
                        <div className="flex items-start gap-3">
                          <ItemAvatar
                            iconType={app.iconType}
                            iconValue={app.iconValue}
                            iconBg={app.iconBg}
                            label={app.name}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="truncate text-sm font-semibold">{app.name}</h3>
                              {rec && (
                                <span
                                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
                                    isNight
                                      ? 'bg-emerald-500/20 text-emerald-200'
                                      : 'bg-[#5a7056]/15 text-[#3f543b]'
                                  }`}
                                >
                                  {rec.version} · {PLATFORM_LABELS[rec.platform]}
                                </span>
                              )}
                            </div>
                            {app.summary && (
                              <p className={`mt-1 line-clamp-2 text-xs ${mutedCls}`}>{app.summary}</p>
                            )}
                          </div>
                        </div>

                        <div
                          className={`mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 ${
                            isNight ? 'border-white/10' : 'border-[#efe2ce]'
                          }`}
                        >
                          <span className={`text-[11px] tabular-nums ${mutedCls}`}>
                            {rec ? `${formatFileSize(rec.fileSize)} · ` : ''}
                            累计下载 {app.totalDownloads} 次
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSelectSoftwareDetail(app.slug)}
                              className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${cardCls}`}
                            >
                              <Layers className="size-3.5" />
                              详情
                            </button>
                            {rec && (
                              <a
                                href={`/api/public/downloads/${rec.id}`}
                                target={rec.sourceType === 'external' ? '_blank' : undefined}
                                rel={rec.sourceType === 'external' ? 'noopener noreferrer' : undefined}
                                className="inline-flex items-center gap-1 rounded-xl bg-[#5a7056] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
                              >
                                <Download className="size-3.5" />
                                立即下载
                              </a>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 3. PHONE: Mobile Apps */}
          {zone === 'phone' && (
            <div className="space-y-4">
              {softwareLoading ? (
                <div className="space-y-2.5">
                  {[0, 1].map((i) => (
                    <div
                      key={i}
                      className={`h-24 animate-pulse rounded-2xl ${isNight ? 'bg-white/8' : 'bg-black/6'}`}
                    />
                  ))}
                </div>
              ) : (
                <>
                  {mobileApps.length === 0 && (
                    <div
                      className={`rounded-2xl border p-4 text-center ${
                        isNight ? 'border-white/10 bg-white/[0.04]' : 'border-[#ecdcc4] bg-[#f8efe0]'
                      }`}
                    >
                      <Smartphone className={`mx-auto size-7 ${mutedCls}`} />
                      <p className="mt-2 text-xs font-medium">暂无单独的 Android / iOS 移动包</p>
                      <p className={`mt-1 text-[11px] ${mutedCls}`}>
                        {software.length > 0
                          ? '以下为你展示当前已发布的全部软件应用：'
                          : '后续在后台发布 Android / iOS 安装包后将自动同步到桌面手机。'}
                      </p>
                    </div>
                  )}

                  <div className="space-y-3">
                    {(mobileApps.length > 0 ? mobileApps : software).map((app) => {
                      const mobileRel =
                        app.releases.find(
                          (r) => (r.platform === 'android' || r.platform === 'ios') && r.isLatest,
                        ) ??
                        app.releases.find(
                          (r) => r.platform === 'android' || r.platform === 'ios',
                        ) ??
                        pickRecommendedRelease(app);

                      return (
                        <article
                          key={app.id}
                          className={`rounded-2xl border p-4 transition-colors ${cardCls}`}
                        >
                          <div className="flex items-start gap-3">
                            <ItemAvatar
                              iconType={app.iconType}
                              iconValue={app.iconValue}
                              iconBg={app.iconBg}
                              label={app.name}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="truncate text-sm font-semibold">{app.name}</h3>
                                {mobileRel && (
                                  <span className="rounded-full bg-[#5a7056]/15 px-2 py-0.5 text-[10px] font-medium text-[#5a7056] dark:text-emerald-300">
                                    {PLATFORM_LABELS[mobileRel.platform]} · {mobileRel.version}
                                  </span>
                                )}
                              </div>
                              {app.summary && (
                                <p className={`mt-1 text-xs ${mutedCls}`}>{app.summary}</p>
                              )}
                              <div className="mt-3 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => onSelectSoftwareDetail(app.slug)}
                                  className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-medium ${cardCls}`}
                                >
                                  查看详情
                                </button>
                                {mobileRel && (
                                  <a
                                    href={`/api/public/downloads/${mobileRel.id}`}
                                    target={
                                      mobileRel.sourceType === 'external' ? '_blank' : undefined
                                    }
                                    rel={
                                      mobileRel.sourceType === 'external'
                                        ? 'noopener noreferrer'
                                        : undefined
                                    }
                                    className="inline-flex items-center gap-1 rounded-xl bg-[#5a7056] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                                  >
                                    <Download className="size-3.5" />
                                    获取安装包
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* 4. BOOKSHELF: Categorized Resource Navigation */}
          {zone === 'bookshelf' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[160px] flex-1">
                  <SearchIcon className={`pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 ${mutedCls}`} />
                  <input
                    type="text"
                    value={siteQuery}
                    onChange={(e) => setSiteQuery(e.target.value)}
                    placeholder="过滤书架资源、标签或简介…"
                    className={`h-9 w-full rounded-xl border pl-8 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#5a7056] ${inputCls}`}
                  />
                </div>
                {hasIntranet && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = toggleNetworkMode();
                      toast.success(next === 'intranet' ? '已切换为内网优先' : '已切换为外网优先');
                    }}
                    className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${cardCls}`}
                  >
                    {networkMode === 'intranet' ? (
                      <Network className="size-3.5" />
                    ) : (
                      <Globe className="size-3.5" />
                    )}
                    {networkMode === 'intranet' ? '内网优先' : '外网优先'}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedGroupId('all')}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${chipCls(selectedGroupId === 'all')}`}
                >
                  全部 ({sites.length})
                </button>
                {groups.map((g) => {
                  const count = sites.filter((s) => s.groupId === g.id).length;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGroupId(g.id)}
                      className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${chipCls(selectedGroupId === g.id)}`}
                    >
                      {g.name} ({count})
                    </button>
                  );
                })}
              </div>

              {loading ? (
                <p className={`py-8 text-center text-sm ${mutedCls}`}>正在整理书架…</p>
              ) : bookshelfSites.length === 0 ? (
                <p className={`py-8 text-center text-sm ${mutedCls}`}>没有找到匹配的资源</p>
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {bookshelfSites.map((site) => (
                    <div
                      key={site.id}
                      className={`flex items-start gap-3 rounded-2xl border p-3 transition-colors ${cardCls}`}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenSite(site)}
                        className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-left"
                      >
                        <ItemAvatar
                          iconType={site.iconType}
                          iconValue={site.iconValue}
                          iconBg={site.iconBg}
                          label={site.title}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold">{site.title}</div>
                          {site.description && (
                            <p className={`mt-0.5 line-clamp-2 text-[11px] leading-snug ${mutedCls}`}>
                              {site.description}
                            </p>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        title="反馈链接失效"
                        aria-label={`反馈 ${site.title} 失效`}
                        onClick={() => onReportBroken({ id: site.id, title: site.title })}
                        className={`flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg opacity-60 transition hover:opacity-100 ${
                          isNight ? 'hover:bg-white/10' : 'hover:bg-black/6'
                        }`}
                      >
                        <Flag className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 5. KEYBOARD: Aggregated Search (reusing SearchBar!) */}
          {zone === 'keyboard' && (
            <div className="space-y-3">
              <p className={`text-center text-[11px] ${mutedCls}`}>
                支持上下方向键选择联想词，即时检索站内 {sites.length} 个作品与 {software.length}{' '}
                款软件
              </p>
              <div className="rounded-2xl bg-[#25303f] p-4 shadow-inner">
                <SearchBar
                  sites={sites}
                  software={software}
                  defaultEngineId={searchCfg?.defaultEngine ?? 'bing'}
                  enableSuggest={searchCfg?.enableSuggest ?? true}
                  enableLocalFilter={searchCfg?.enableLocalFilter ?? true}
                  openInNewTab={searchCfg?.openInNewTab ?? true}
                  onOpenSite={(s) => {
                    onOpenSite(s);
                    onClose();
                  }}
                  onSelectSoftware={(app) => {
                    onSelectSoftwareDetail(app.slug);
                    onClose();
                  }}
                />
              </div>
            </div>
          )}

          {/* 6. FRAME & CARD: About Me, Studio Stats & Contact */}
          {(zone === 'frame' || zone === 'card') && (
            <div className="space-y-5">
              <div
                className={`rounded-2xl border p-4 ${
                  isNight ? 'border-white/10 bg-white/[0.04]' : 'border-[#ecdcc4] bg-white/75'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold">{profile?.title || '我的数字工作室'}</h3>
                    {profile?.subtitle && (
                      <p className="mt-0.5 text-xs font-medium text-[#5a7056] dark:text-emerald-300">
                        {profile.subtitle}
                      </p>
                    )}
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      isNight ? 'bg-white/10 text-amber-200' : 'bg-[#f1e4cf] text-[#7a543f]'
                    }`}
                  >
                    {zone === 'card' ? '名片' : '工作室档案'}
                  </span>
                </div>
                <p className={`mt-3 whitespace-pre-line text-sm leading-relaxed ${mutedCls}`}>
                  {profile?.intro ||
                    '欢迎来到我的 3D 个人数字工作室！这里汇聚了我的开源项目、自研软件与精选资源导航，数据与 2D 导航页和后台实时同步。'}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className={`rounded-2xl border p-3 ${cardCls}`}>
                  <div className="text-lg font-bold tabular-nums">{sites.length}</div>
                  <div className={`text-[11px] ${mutedCls}`}>作品与资源</div>
                </div>
                <div className={`rounded-2xl border p-3 ${cardCls}`}>
                  <div className="text-lg font-bold tabular-nums">{software.length}</div>
                  <div className={`text-[11px] ${mutedCls}`}>发布软件</div>
                </div>
                <div className={`rounded-2xl border p-3 ${cardCls}`}>
                  <div className="text-lg font-bold tabular-nums">{totalDownloads}</div>
                  <div className={`text-[11px] ${mutedCls}`}>累计下载</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {profile?.email && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleCopyEmail()}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#5a7056] px-3.5 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90"
                    >
                      {copiedEmail ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      {copiedEmail ? '已复制邮箱' : profile.email}
                    </button>
                    <a
                      href={`mailto:${profile.email}`}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium ${cardCls}`}
                    >
                      <Mail className="size-3.5" />
                      发送邮件
                    </a>
                  </>
                )}
                {profile?.github && (
                  <a
                    href={profile.github}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium ${cardCls}`}
                  >
                    <Github className="size-3.5" />
                    GitHub 主页
                  </a>
                )}
              </div>

              {(profile?.icp || profile?.footerNote) && (
                <div
                  className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3 text-[11px] ${
                    isNight ? 'border-white/10 text-slate-400' : 'border-[#ecdcc4] text-[#8d6b58]'
                  }`}
                >
                  {profile.icp && (
                    <a
                      href="https://beian.miit.gov.cn/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {profile.icp}
                    </a>
                  )}
                  {profile.footerNote && <span>{profile.footerNote}</span>}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
