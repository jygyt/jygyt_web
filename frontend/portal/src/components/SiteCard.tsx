import { useEffect, useState } from 'react';
import { Code2, ExternalLink, Flag } from 'lucide-react';
import type { NavSite } from '@/types/portal';
import { pickFallbackColor, resolveLucideIcon } from '@/utils/iconFallback';

interface SiteCardProps {
  site: NavSite;
  iconSize: number;
  iconRadius: number;
  networkMode: 'public' | 'intranet';
  onOpen: (site: NavSite) => void;
  onReportBroken?: (site: NavSite) => void;
}

export function SiteCard({
  site,
  iconSize,
  iconRadius,
  networkMode,
  onOpen,
  onReportBroken,
}: SiteCardProps) {
  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [site.iconValue]);

  const LucideIcon = resolveLucideIcon(site.iconValue);
  const bg = site.iconBg || pickFallbackColor(site.title);

  const hasIntranet = Boolean(site.intranetUrl);
  const usingIntranet = networkMode === 'intranet' && hasIntranet;

  const iconBox = (sizePx: number) => (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden shadow-md transition-transform duration-180 group-hover:scale-105"
      style={{
        width: sizePx,
        height: sizePx,
        borderRadius: iconRadius,
        backgroundColor: site.iconType === 'image' && !imgErr ? 'rgba(255,255,255,0.12)' : bg,
      }}
    >
      {site.iconType === 'image' && site.iconValue && !imgErr ? (
        <img
          src={site.iconValue}
          alt=""
          loading="lazy"
          onError={() => setImgErr(true)}
          className="h-full w-full object-cover"
        />
      ) : site.iconType === 'lucide' ? (
        <LucideIcon className="size-6 text-white" />
      ) : (
        <span className="text-lg font-semibold text-white">
          {(site.iconValue || site.title).slice(0, 2)}
        </span>
      )}

      {site.enableHealthCheck && site.healthStatus !== 'unknown' && (
        <span
          title={
            site.healthStatus === 'up'
              ? `在线${site.latencyMs ? ` · ${site.latencyMs}ms` : ''}`
              : '最近探活异常'
          }
          className={`absolute right-1.5 top-1.5 size-2 rounded-full ring-2 ring-zinc-950/80 ${
            site.healthStatus === 'up' ? 'bg-emerald-400' : 'bg-red-400'
          }`}
        />
      )}
    </div>
  );

  // 2x1 / 2x2 重点作品展示卡片（使用拉伸覆盖按钮避免嵌套交互控件，符合 ARIA 规范）
  if (site.cardSize === '2x1' || site.cardSize === '2x2') {
    const isLarge = site.cardSize === '2x2';
    return (
      <article
        title={site.description || site.title}
        className={`group portal-glass relative col-span-2 flex flex-col justify-between rounded-2xl p-4 text-left transition-all duration-180 hover:-translate-y-0.5 hover:bg-white/20 focus-within:ring-2 focus-within:ring-emerald-400 ${
          isLarge ? 'row-span-2 min-h-[180px]' : 'min-h-[96px]'
        }`}
      >
        <div className="flex items-start gap-3">
          {iconBox(48)}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-sm font-semibold text-white">
                <button
                  type="button"
                  onClick={() => onOpen(site)}
                  className="cursor-pointer text-left focus:outline-none after:absolute after:inset-0 after:rounded-2xl"
                >
                  {site.title}
                </button>
              </h3>
              {usingIntranet && (
                <span className="shrink-0 rounded bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                  内网
                </span>
              )}
              <ExternalLink className="ml-auto size-3.5 shrink-0 text-zinc-300 opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            {site.description && (
              <p
                className={`mt-1 text-xs leading-relaxed text-zinc-200/85 ${
                  isLarge ? 'line-clamp-3' : 'line-clamp-1'
                }`}
              >
                {site.description}
              </p>
            )}
          </div>
        </div>

        {(site.tags.length > 0 || site.repoUrl || onReportBroken) && (
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {site.tags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-medium text-zinc-100"
                >
                  {tag}
                </span>
              ))}
            </div>
            <div className="relative z-10 flex shrink-0 items-center gap-1">
              {site.repoUrl && (
                <a
                  href={site.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`查看 ${site.title} 源码仓库`}
                  title="查看源码仓库"
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-zinc-300 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <Code2 className="size-3" />
                  <span>源码</span>
                </a>
              )}
              {onReportBroken && (
                <button
                  type="button"
                  onClick={() => onReportBroken(site)}
                  aria-label={`反馈「${site.title}」链接失效`}
                  title="反馈链接失效"
                  className="inline-flex items-center rounded-md p-1 text-zinc-400 opacity-75 transition-opacity hover:bg-white/15 hover:text-amber-300 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <Flag className="size-3" />
                </button>
              )}
            </div>
          </div>
        )}
      </article>
    );
  }

  // 默认 1x1 极简无边框圆角图标
  return (
    <div className="group relative flex flex-col items-center">
      <button
        type="button"
        onClick={() => onOpen(site)}
        title={site.description ? `${site.title} — ${site.description}` : site.title}
        className="flex w-full flex-col items-center gap-2 rounded-2xl p-2 text-center transition-transform duration-180 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        {iconBox(iconSize)}
        <span className="portal-text-shadow flex max-w-full items-center gap-1 text-xs font-medium text-zinc-100">
          <span className="truncate">{site.title}</span>
          {usingIntranet && (
            <span className="shrink-0 rounded bg-sky-500/30 px-1 text-[9px] text-sky-100">内</span>
          )}
        </span>
      </button>
      {onReportBroken && (
        <button
          type="button"
          onClick={() => onReportBroken(site)}
          aria-label={`反馈「${site.title}」链接失效`}
          title="反馈链接失效"
          className="absolute right-1 top-1 inline-flex size-5 items-center justify-center rounded-full bg-zinc-950/70 text-zinc-300 opacity-75 transition-opacity hover:bg-zinc-900 hover:text-amber-300 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 sm:opacity-0 sm:group-hover:opacity-100"
        >
          <Flag className="size-2.5" />
        </button>
      )}
    </div>
  );
}
