import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Package,
  Share2,
} from 'lucide-react';
import { toast } from 'sonner';
import type { SiteProfileSetting, SoftwareApp, SoftwareRelease } from '@/types/portal';
import { applySoftwareHead } from '@/utils/head';
import { pickFallbackColor, resolveLucideIcon } from '@/utils/iconFallback';
import {
  detectUserPlatform,
  formatFileSize,
  pickRecommendedRelease,
  PLATFORM_LABELS,
} from '@/utils/releases';

interface SoftwareDetailPageProps {
  app: SoftwareApp;
  profile?: SiteProfileSetting;
  onBack?: () => void;
}

export function SoftwareDetailPage({ app, profile, onBack }: SoftwareDetailPageProps) {
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [imgErr, setImgErr] = useState(false);
  const [platformFilter, setPlatformFilter] = useState<string>('all_platforms');

  useEffect(() => {
    setImgErr(false);
    setPlatformFilter('all_platforms');
    applySoftwareHead(app, profile);
  }, [app, profile]);

  const userOs = useMemo(() => detectUserPlatform(), []);
  const recommended = useMemo(() => pickRecommendedRelease(app), [app]);
  const availablePlatforms = useMemo(
    () => Array.from(new Set(app.releases.map((r) => r.platform))),
    [app.releases],
  );
  const filteredReleases = useMemo(
    () =>
      platformFilter === 'all_platforms'
        ? app.releases
        : app.releases.filter((r) => r.platform === platformFilter || r.platform === 'all'),
    [app.releases, platformFilter],
  );

  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast.success('已复制软件详情链接');
    } catch {
      window.prompt('复制软件详情链接', location.href);
    }
  };

  const handleBack = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!onBack || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onBack();
  };

  const Icon = resolveLucideIcon(app.iconValue);
  const bg = app.iconBg || pickFallbackColor(app.name);
  const showImg = app.iconType === 'image' && app.iconValue && !imgErr;

  const handleCopySha = async (rel: SoftwareRelease) => {
    try {
      await navigator.clipboard.writeText(rel.sha256);
      setCopiedId(rel.id);
      toast.success('已复制 SHA-256 校验码');
      window.setTimeout(() => setCopiedId((id) => (id === rel.id ? null : id)), 2000);
    } catch {
      window.prompt('复制 SHA-256 校验码', rel.sha256);
    }
  };

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 text-zinc-100 sm:py-14">
      <nav className="mb-5 flex items-center justify-between text-sm">
        <a
          href="/software"
          onClick={handleBack}
          className="inline-flex items-center gap-2 text-zinc-200 transition-colors hover:text-emerald-300"
        >
          <ArrowLeft className="size-4" />
          全部软件
        </a>
        <button
          type="button"
          onClick={() => void share()}
          className="inline-flex items-center gap-2 text-zinc-200 transition-colors hover:text-emerald-300"
        >
          <Share2 className="size-4" />
          分享链接
        </button>
      </nav>

      <article className="portal-glass-panel overflow-hidden rounded-2xl shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 p-6">
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            <span
              className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-white shadow-md"
              style={{
                backgroundColor: showImg ? 'rgba(255,255,255,0.12)' : bg,
              }}
            >
              {showImg ? (
                <img
                  src={app.iconValue}
                  alt=""
                  onError={() => setImgErr(true)}
                  className="size-10 object-contain"
                />
              ) : app.iconType === 'lucide' ? (
                <Icon className="size-6" />
              ) : (
                <span className="text-base font-semibold">
                  {(app.iconValue || app.name).slice(0, 2)}
                </span>
              )}
            </span>

            <div className="min-w-0">
              <h1 className="break-words text-2xl font-semibold text-white">{app.name}</h1>
              {app.summary && <p className="mt-0.5 text-xs text-zinc-300">{app.summary}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-2.5 text-[11px] text-zinc-400">
                <span className="tabular-nums">累计下载 {app.totalDownloads} 次</span>
                {app.homepageUrl && (
                  <a
                    href={app.homepageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
                  >
                    <ExternalLink className="size-3" />
                    项目主页
                  </a>
                )}
                {app.repoUrl && (
                  <a
                    href={app.repoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
                  >
                    <Code2 className="size-3" />
                    源码仓库
                  </a>
                )}
              </div>
            </div>
          </div>

          {recommended && (
            <div className="flex flex-col items-end gap-1">
              <a
                href={`/api/public/downloads/${recommended.id}`}
                target={recommended.sourceType === 'external' ? '_blank' : undefined}
                rel={recommended.sourceType === 'external' ? 'noopener noreferrer' : undefined}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-medium text-zinc-950 transition-colors hover:bg-emerald-400"
              >
                <Download className="size-4" />
                下载 {PLATFORM_LABELS[recommended.platform]} 版
              </a>
              <span className="text-[11px] text-zinc-400 tabular-nums">
                {recommended.version} · {recommended.arch} · {formatFileSize(recommended.fileSize)}
              </span>
            </div>
          )}
        </div>

        <div className="space-y-5 p-6">
          {!!app.showcase?.screenshots?.length && (
            <div className="flex snap-x gap-3 overflow-x-auto pb-2">
              {app.showcase.screenshots.map((src, i) => (
                <a
                  key={`${src}-${i}`}
                  href={src}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-4/5 shrink-0 snap-start"
                >
                  <img
                    src={src}
                    loading="lazy"
                    alt={`${app.name} 截图 ${i + 1}`}
                    onError={(e) => {
                      const anchor = e.currentTarget.closest('a');
                      if (anchor) anchor.style.display = 'none';
                    }}
                    className="max-h-80 w-full rounded-xl bg-black/20 object-contain"
                  />
                </a>
              ))}
            </div>
          )}

          {app.description && (
            <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-200">
              {app.description}
            </p>
          )}

          {(
            [
              ['requirements', '系统要求'],
              ['instructions', '使用说明'],
              ['faq', '常见问题'],
            ] as const
          ).map(
            ([field, title]) =>
              app.showcase?.[field] && (
                <section key={field} className="rounded-xl border border-white/10 bg-white/5 p-4">
                  <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    {title}
                  </h2>
                  <p className="whitespace-pre-line break-words text-sm leading-relaxed text-zinc-200">
                    {app.showcase[field]}
                  </p>
                </section>
              ),
          )}

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                可用安装包与版本 ({filteredReleases.length}/{app.releases.length})
              </h3>
              {availablePlatforms.length > 1 && (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPlatformFilter('all_platforms')}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] transition-colors ${
                      platformFilter === 'all_platforms'
                        ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40'
                        : 'bg-white/10 text-zinc-300 hover:bg-white/15'
                    }`}
                  >
                    全部
                  </button>
                  {availablePlatforms.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPlatformFilter(p)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] transition-colors ${
                        platformFilter === p
                          ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40'
                          : 'bg-white/10 text-zinc-300 hover:bg-white/15'
                      }`}
                    >
                      {PLATFORM_LABELS[p] ?? p}
                      {userOs === p ? ' (当前系统)' : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {app.releases.length === 0 ? (
              <div className="flex flex-col items-center rounded-xl border border-white/10 bg-white/5 py-10 text-center">
                <Package className="mb-2 size-6 text-zinc-400" />
                <p className="text-sm font-medium text-zinc-200">暂未上传安装包</p>
                <p className="mt-1 text-xs text-zinc-400">站长发布版本后即可在此下载。</p>
              </div>
            ) : (
              <ul className="space-y-3">
                {filteredReleases.map((rel) => (
                  <li
                    key={rel.id}
                    className="rounded-xl border border-white/10 bg-white/5 p-4 transition-colors hover:bg-white/8"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-sm font-semibold text-white">
                            {rel.version}
                          </span>
                          {rel.isLatest && (
                            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300 ring-1 ring-emerald-400/30">
                              最新
                            </span>
                          )}
                          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-200">
                            {PLATFORM_LABELS[rel.platform] ?? rel.platform} · {rel.arch}
                          </span>
                        </div>
                        <p
                          className="mt-1 truncate font-mono text-xs text-zinc-300"
                          title={rel.fileName}
                        >
                          {rel.fileName}
                        </p>
                        <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
                          {formatFileSize(rel.fileSize)} · 下载 {rel.downloadCount} 次 ·{' '}
                          {new Date(rel.createdAt).toLocaleDateString('zh-CN')}
                        </p>
                      </div>

                      <a
                        href={`/api/public/downloads/${rel.id}`}
                        target={rel.sourceType === 'external' ? '_blank' : undefined}
                        rel={rel.sourceType === 'external' ? 'noopener noreferrer' : undefined}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-medium text-zinc-950 transition-colors hover:bg-emerald-400"
                      >
                        <Download className="size-3.5" />
                        下载安装包
                      </a>
                    </div>

                    {rel.changelog && (
                      <p className="mt-2.5 whitespace-pre-line border-t border-white/10 pt-2.5 text-xs leading-relaxed text-zinc-300">
                        {rel.changelog}
                      </p>
                    )}

                    {rel.sha256 && (
                      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-black/30 px-3 py-1.5">
                        <code className="truncate text-[11px] text-zinc-400">
                          SHA-256: {rel.sha256}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopySha(rel)}
                          aria-label="复制 SHA-256 校验码"
                          className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10 hover:text-white"
                        >
                          {copiedId === rel.id ? (
                            <Check className="size-3 text-emerald-400" />
                          ) : (
                            <Copy className="size-3" />
                          )}
                          {copiedId === rel.id ? '已复制' : '复制'}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </article>
    </main>
  );
}
