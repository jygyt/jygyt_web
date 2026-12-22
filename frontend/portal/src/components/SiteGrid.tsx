import { Compass, RefreshCw } from 'lucide-react';
import type { NavSite } from '@/types/portal';
import { SiteCard } from './SiteCard';

interface SiteGridProps {
  loading: boolean;
  error: string | null;
  sites: NavSite[];
  columns: number;
  iconSize: number;
  iconRadius: number;
  networkMode: 'public' | 'intranet';
  onOpenSite: (site: NavSite) => void;
  onRetry: () => void;
}

export function SiteGrid({
  loading,
  error,
  sites,
  columns,
  iconSize,
  iconRadius,
  networkMode,
  onOpenSite,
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
        <p className="mt-1 text-xs text-zinc-300">
          前往后台管理端即可添加新的个人作品与精选资源。
        </p>
        <a
          href="/admin/"
          className="mt-4 inline-flex items-center rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-medium text-zinc-950 transition-colors hover:bg-emerald-400"
        >
          打开后台管理
        </a>
      </div>
    );
  }

  const desktopCols =
    columns >= 8
      ? 'lg:grid-cols-8'
      : columns === 7
        ? 'lg:grid-cols-7'
        : columns === 5
          ? 'lg:grid-cols-5'
          : 'lg:grid-cols-6';

  return (
    <div
      className={`mx-auto grid w-full max-w-5xl grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4 ${desktopCols}`}
    >
      {sites.map((site) => (
        <SiteCard
          key={site.id}
          site={site}
          iconSize={iconSize}
          iconRadius={iconRadius}
          networkMode={networkMode}
          onOpen={onOpenSite}
        />
      ))}
    </div>
  );
}
