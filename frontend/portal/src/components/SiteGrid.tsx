import { Compass, RefreshCw } from 'lucide-react';
import type { NavSite } from '@/types/portal';
import { SiteCard } from './SiteCard';

interface SiteGridProps {
  showFeatured?: boolean;
  loading: boolean;
  error: string | null;
  sites: NavSite[];
  columns: number;
  iconSize: number;
  iconRadius: number;
  networkMode: 'public' | 'intranet';
  onOpenSite: (site: NavSite) => void;
  onReportBroken?: (site: NavSite) => void;
  onRetry: () => void;
}

export function SiteGrid({
  showFeatured,
  loading,
  error,
  sites,
  columns,
  iconSize,
  iconRadius,
  networkMode,
  onOpenSite,
  onReportBroken,
  onRetry,
}: SiteGridProps) {
  if (loading) {
    return (
      <div className="mx-auto grid w-full max-w-5xl grid-cols-2 gap-x-5 gap-y-5 sm:grid-cols-4 lg:grid-cols-6">
        {Array.from({ length: 12 }).map((_, i) => (
          <div
            key={i}
            className="flex flex-col items-center gap-2 p-2 animate-pulse"
            style={{ animationDelay: `${i * 55}ms` }}
          >
            <div className="size-14 rounded-2xl bg-white/12" />
            <div className="h-3 w-16 rounded bg-white/10" />
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="portal-glass-panel mx-auto flex max-w-sm flex-col items-center rounded-2xl px-6 py-8 text-center">
        <p className="text-sm font-medium text-white">站点数据加载失败</p>
        <p className="mt-1 text-xs text-zinc-300">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-medium text-zinc-950 transition-colors hover:bg-emerald-400"
        >
          <RefreshCw className="size-3.5" />
          重新加载
        </button>
      </div>
    );
  }

  if (sites.length === 0) {
    return (
      <div className="portal-glass-panel mx-auto flex max-w-sm flex-col items-center rounded-2xl px-6 py-10 text-center">
        <span className="mb-3 flex size-12 items-center justify-center rounded-full bg-white/10 text-zinc-300">
          <Compass className="size-6" />
        </span>
        <h3 className="text-sm font-semibold text-white">当前分类还没有作品</h3>
        <p className="mt-1 text-xs text-zinc-300">试试其他分类，或在上方搜索。</p>
      </div>
    );
  }

  if (showFeatured && sites.some((site) => site.isFeatured)) {
    const featured = sites.filter((site) => site.isFeatured);
    const others = sites.filter((site) => !site.isFeatured);
    const gridProps = {
      loading,
      error,
      columns,
      iconSize,
      iconRadius,
      networkMode,
      onOpenSite,
      onReportBroken,
      onRetry,
    };
    const featuredSpan = featured.reduce(
      (sum, item) => sum + (item.cardSize === '1x1' ? 1 : 2),
      0,
    );
    const featuredCols = featuredSpan <= 4 ? Math.min(columns, 4) : columns;

    return (
      <div className="mx-auto max-w-5xl space-y-9">
        <section>
          <h2 className="mb-5 flex items-center gap-2 text-sm font-semibold text-white">
            <span className="h-4 w-1 rounded-full bg-emerald-300" />
            精选作品
          </h2>
          <SiteGrid {...gridProps} columns={featuredCols} sites={featured} />
        </section>
        {others.length > 0 && (
          <section className="border-t border-white/15 pt-6">
            <h2 className="mb-5 text-sm font-semibold text-zinc-200">更多资源</h2>
            <SiteGrid {...gridProps} sites={others} />
          </section>
        )}
      </div>
    );
  }

  const desktopCols =
    columns >= 10
      ? 'lg:grid-cols-10'
      : columns === 9
        ? 'lg:grid-cols-9'
        : columns === 8
          ? 'lg:grid-cols-8'
          : columns === 7
            ? 'lg:grid-cols-7'
            : columns === 5
              ? 'lg:grid-cols-5'
              : columns <= 4
                ? 'lg:grid-cols-4'
                : 'lg:grid-cols-6';

  return (
    <div
      className={`mx-auto grid w-full max-w-5xl grid-flow-dense grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4 ${desktopCols}`}
    >
      {sites.map((site) => (
        <SiteCard
          key={site.id}
          site={site}
          iconSize={iconSize}
          iconRadius={iconRadius}
          networkMode={networkMode}
          onOpen={onOpenSite}
          onReportBroken={onReportBroken}
        />
      ))}
    </div>
  );
}
