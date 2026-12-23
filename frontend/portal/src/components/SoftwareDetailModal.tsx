import { useEffect } from 'react';
import { Check, Code2, Copy, Download, ExternalLink, Package, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { SoftwareApp, SoftwareRelease } from '@/types/portal';
import { pickFallbackColor, resolveLucideIcon } from '@/utils/iconFallback';

export const PLATFORM_LABELS: Record<SoftwareRelease['platform'], string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  android: 'Android',
  ios: 'iOS',
  all: '全平台',
};

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '外链大小未知';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function detectUserPlatform(): SoftwareRelease['platform'] | null {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('android')) return 'android';
  if (ua.includes('iphone') || ua.includes('ipad') || (ua.includes('macintosh') && navigator.maxTouchPoints > 1)) return 'ios';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos';
  if (ua.includes('linux')) return 'linux';
  if (ua.includes('windows')) return 'windows';
  return null;
}

export function pickRecommendedRelease(app: SoftwareApp): SoftwareRelease | null {
  if (!app.releases || app.releases.length === 0) return null;
  const userOs = detectUserPlatform();
  const native = app.releases.filter((r) => r.platform === userOs);
  const candidates = native.length ? native : app.releases.filter((r) => r.platform === 'all');
  // Let visitors choose when the browser cannot distinguish CPU architectures.
  if (new Set(candidates.map((r) => r.arch.toLowerCase())).size > 1) return null;
  return candidates.find((r) => r.isLatest) ?? candidates[0] ?? null;
}

interface SoftwareDetailModalProps {
  app: SoftwareApp | null;
  onClose: () => void;
}

export function SoftwareDetailModal({ app, onClose }: SoftwareDetailModalProps) {
  const [copiedId, setCopiedId] = useState<number | null>(null);

  useEffect(() => {
    if (!app) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [app, onClose]);

  if (!app) return null;

  const Icon = resolveLucideIcon(app.iconValue);
  const bg = app.iconBg || pickFallbackColor(app.name);

  const handleCopySha = async (rel: SoftwareRelease) => {
    try {
      await navigator.clipboard.writeText(rel.sha256);
      setCopiedId(rel.id);
      toast.success('已复制 SHA-256 校验码');
      window.setTimeout(() => setCopiedId((id) => (id === rel.id ? null : id)), 2000);
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-xs" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${app.name} 下载详情`}
        className="portal-glass-panel relative z-10 flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl text-zinc-100 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 p-6">
          <div className="flex min-w-0 items-start gap-3.5">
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

            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold text-white">{app.name}</h2>
              {app.summary && <p className="mt-0.5 text-xs text-zinc-300">{app.summary}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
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

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭软件详情弹窗"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {app.description && (
            <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-200">
              {app.description}
            </p>
          )}

          <div>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              可用安装包与版本 ({app.releases.length})
            </h3>

            {app.releases.length === 0 ? (
              <div className="flex flex-col items-center rounded-xl border border-white/10 bg-white/5 py-10 text-center">
                <Package className="mb-2 size-6 text-zinc-400" />
                <p className="text-sm font-medium text-zinc-200">暂未上传安装包</p>
                <p className="mt-1 text-xs text-zinc-400">站长发布版本后即可在此下载。</p>
              </div>
            ) : (
              <ul className="space-y-3">
                {app.releases.map((rel) => (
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
                        <p className="mt-1 truncate font-mono text-xs text-zinc-300" title={rel.fileName}>
                          {rel.fileName}
                        </p>
                        <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
                          {formatFileSize(rel.fileSize)} · 下载 {rel.downloadCount} 次 ·{' '}
                          {new Date(rel.createdAt).toLocaleDateString('zh-CN')}
                        </p>
                      </div>

                      <a
                        href={`/api/public/downloads/${rel.id}`}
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
      </div>
    </div>
  );
}
