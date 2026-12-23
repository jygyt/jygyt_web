import { Download, Layers, Package } from 'lucide-react';
import type { SoftwareApp } from '@/types/portal';
import { pickFallbackColor, resolveLucideIcon } from '@/utils/iconFallback';
import { formatFileSize, pickRecommendedRelease, PLATFORM_LABELS } from './SoftwareDetailPage';

interface SoftwareGridProps {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  software: SoftwareApp[];
}

export function SoftwareGrid({ loading, error, onRetry, software }: SoftwareGridProps) {
  if (loading) {
    return (
      <div className="mx-auto grid w-full max-w-5xl gap-4 md:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="portal-glass h-40 animate-pulse rounded-2xl p-5" />
        ))}
      </div>
    );
  }

  if (error || software.length === 0) {
    return (
      <div className="portal-glass-panel mx-auto flex max-w-sm flex-col items-center rounded-2xl px-6 py-10 text-center">
        <span className="mb-3 flex size-12 items-center justify-center rounded-full bg-white/10 text-zinc-300">
          <Package className="size-6" />
        </span>
        <h3 className="text-sm font-semibold text-white">
          {error ? '软件列表加载失败' : '暂无可下载的软件'}
        </h3>
        {error ? (
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 rounded-lg bg-emerald-500 px-3 py-2 text-sm text-zinc-950 hover:bg-emerald-400"
          >
            重新加载
          </button>
        ) : (
          <p className="mt-1 text-xs text-zinc-300">新版本发布后会显示在这里。</p>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4 md:grid-cols-2">
      {software.map((app) => {
        const Icon = resolveLucideIcon(app.iconValue);
        const bg = app.iconBg || pickFallbackColor(app.name);
        const recommended = pickRecommendedRelease(app);
        const platforms = Array.from(new Set(app.releases.map((r) => r.platform)));

        return (
          <article
            key={app.id}
            className="portal-glass flex flex-col justify-between rounded-2xl p-5 text-left transition-all duration-180 hover:-translate-y-0.5 hover:bg-white/20"
          >
            <div className="flex items-start gap-3.5">
              <span
                className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-white shadow-md"
                style={{
                  backgroundColor: app.iconType === 'image' ? 'rgba(255,255,255,0.12)' : bg,
                }}
              >
                {app.iconType === 'image' && app.iconValue ? (
                  <img src={app.iconValue} alt="" className="size-10 object-contain" />
                ) : app.iconType === 'lucide' ? (
                  <Icon className="size-6" />
                ) : (
                  <span className="text-base font-semibold">
                    {(app.iconValue || app.name).slice(0, 2)}
                  </span>
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate text-base font-semibold text-white">
                    <a href={`/software/${encodeURIComponent(app.slug)}`} className="hover:underline">{app.name}</a>
                  </h3>
                  {recommended && (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-200 ring-1 ring-emerald-400/30">
                      {recommended.version} · {PLATFORM_LABELS[recommended.platform]} · {recommended.arch}
                    </span>
                  )}
                </div>
                {app.summary && (
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-200/85">
                    {app.summary}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {platforms.map((p) => (
                    <span
                      key={p}
                      className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-medium text-zinc-100"
                    >
                      {PLATFORM_LABELS[p] ?? p}
                    </span>
                  ))}
                  {app.tags.slice(0, 2).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-black/25 px-2 py-0.5 text-[10px] text-zinc-300"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3.5">
              <span className="text-[11px] text-zinc-300 tabular-nums">
                {recommended ? `${formatFileSize(recommended.fileSize)} · ` : ''}
                下载 {app.totalDownloads} 次
              </span>

              <div className="flex items-center gap-2">
                <a
                  href={`/software/${encodeURIComponent(app.slug)}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <Layers className="size-3.5" />
                  {!recommended && app.releases.length > 0 ? '选择版本' : '查看详情'} ({app.releases.length})
                </a>

                {recommended && (
                  <a
                    href={`/api/public/downloads/${recommended.id}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-medium text-zinc-950 transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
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
  );
}
