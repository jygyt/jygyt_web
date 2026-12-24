import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  Link2,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch, Tooltip } from '@/components/ui/controls';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { EmptyState, ToneBadge } from '@/components/ui/primitives';
import { adminApi, type SoftwareApp, type SoftwareRelease } from '@/lib/api';
import { formatBytes } from '@/lib/utils';

const PLATFORM_LABELS: Record<SoftwareRelease['platform'], string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  android: 'Android',
  ios: 'iOS',
  all: '全平台',
};

interface SoftwareReleasesSheetProps {
  open: boolean;
  app: SoftwareApp | null;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}

export function SoftwareReleasesSheet({
  open,
  app,
  onOpenChange,
  onChanged,
}: SoftwareReleasesSheetProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'local' | 'external'>('local');
  const [version, setVersion] = useState('v1.0.0');
  const [platform, setPlatform] = useState<SoftwareRelease['platform']>('windows');
  const [arch, setArch] = useState('x64');
  const [changelog, setChangelog] = useState('');
  const [editing, setEditing] = useState<SoftwareRelease | null>(null);
  const [isLatest, setIsLatest] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [externalUrl, setExternalUrl] = useState('');
  const [externalFileName, setExternalFileName] = useState('');
  const [externalSizeMb, setExternalSizeMb] = useState('');
  const [externalSha256, setExternalSha256] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Reset form and inline edit state whenever switching software or reopening drawer
  useEffect(() => {
    setMode('local');
    setVersion('v1.0.0');
    setPlatform('windows');
    setArch('x64');
    setChangelog('');
    setEditing(null);
    setIsLatest(true);
    setSelectedFile(null);
    setExternalUrl('');
    setExternalFileName('');
    setExternalSizeMb('');
    setExternalSha256('');
    setProgress(0);
    setCopiedId(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [open, app?.id]);

  if (!app) return null;

  const resetForm = () => {
    setSelectedFile(null);
    setExternalUrl('');
    setExternalFileName('');
    setExternalSizeMb('');
    setExternalSha256('');
    setChangelog('');
    setProgress(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!version.trim()) {
      toast.error('请输入版本号（如 v1.0.0）');
      return;
    }

    setSubmitting(true);
    setProgress(0);
    try {
      if (mode === 'local') {
        if (!selectedFile) {
          toast.error('请先选择要上传的安装包文件');
          setSubmitting(false);
          return;
        }
        const fd = new FormData();
        fd.append('version', version.trim());
        fd.append('platform', platform);
        fd.append('arch', arch);
        fd.append('changelog', changelog.trim());
        fd.append('isLatest', String(isLatest));
        fd.append('file', selectedFile);

        await adminApi.uploadSoftwareRelease(app.id, fd, (p) => setProgress(p));
        toast.success(`版本 ${version} 安装包已上传并自动计算 SHA-256`);
      } else {
        if (!externalUrl.trim() || !/^https?:\/\/.+/i.test(externalUrl.trim())) {
          toast.error('请输入以 http:// 或 https:// 开头的外部下载地址');
          setSubmitting(false);
          return;
        }
        const shaClean = externalSha256.trim().toLowerCase();
        if (shaClean && !/^[0-9a-f]{64}$/.test(shaClean)) {
          toast.error('SHA-256 需为 64 位十六进制字符串');
          setSubmitting(false);
          return;
        }
        const parsedMb = externalSizeMb.trim() ? Number(externalSizeMb.trim()) : 0;
        if (externalSizeMb.trim() && (!Number.isFinite(parsedMb) || parsedMb < 0)) {
          toast.error('文件大小（MB）格式不正确');
          setSubmitting(false);
          return;
        }
        await adminApi.createExternalRelease(app.id, {
          version: version.trim(),
          platform,
          arch,
          externalUrl: externalUrl.trim(),
          fileName: externalFileName.trim() || undefined,
          fileSize: parsedMb > 0 ? Math.round(parsedMb * 1024 * 1024) : 0,
          sha256: shaClean || undefined,
          changelog: changelog.trim(),
          isLatest,
        });
        toast.success(`外链版本 ${version} 已发布`);
      }
      resetForm();
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '发布失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleVisible = async (rel: SoftwareRelease) => {
    try {
      await adminApi.updateRelease(rel.id, { isVisible: !rel.isVisible });
      toast.success(rel.isVisible ? '已隐藏该版本' : '已公开该版本');
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleDelete = async (rel: SoftwareRelease) => {
    if (
      !window.confirm(`确认删除版本 ${rel.version}（${rel.fileName}）吗？本地安装包文件会同步删除。`)
    ) {
      return;
    }
    try {
      await adminApi.deleteRelease(rel.id);
      if (editing?.id === rel.id) setEditing(null);
      toast.success('版本与安装包已删除');
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleCopySha = async (rel: SoftwareRelease) => {
    try {
      await navigator.clipboard.writeText(rel.sha256);
      setCopiedId(rel.id);
      toast.success('已复制 SHA-256');
      window.setTimeout(() => setCopiedId((prev) => (prev === rel.id ? null : prev)), 1500);
    } catch {
      window.prompt('复制 SHA-256 校验码', rel.sha256);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SheetContent className="max-w-2xl">
        <div className="border-b border-border px-6 py-4">
          <DialogTitle className="text-base font-semibold">
            {app.name} · 版本与安装包管理
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
            支持直接上传安装包至服务器（最高 512MB，Nginx 零拷贝断点续传）或添加外部下载链接；同平台不同架构可各自独立标记最新版本。
          </DialogDescription>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* 发布新版本表单 */}
          <form
            onSubmit={handlePublish}
            className="space-y-4 rounded-lg border border-border bg-muted/20 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                发布新版本
              </span>
              <div className="inline-flex rounded-md border border-border bg-card p-0.5">
                <button
                  type="button"
                  onClick={() => setMode('local')}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs ${
                    mode === 'local'
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground'
                  }`}
                >
                  <Upload className="size-3" />
                  上传安装包
                </button>
                <button
                  type="button"
                  onClick={() => setMode('external')}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs ${
                    mode === 'external'
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground'
                  }`}
                >
                  <Link2 className="size-3" />
                  外部直链
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">版本号 *</label>
                <Input
                  maxLength={64}
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="v1.0.0"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">目标平台</label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as SoftwareRelease['platform'])}
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                >
                  <option value="windows">Windows</option>
                  <option value="macos">macOS</option>
                  <option value="linux">Linux</option>
                  <option value="android">Android</option>
                  <option value="ios">iOS</option>
                  <option value="all">全平台</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">架构</label>
                <select
                  value={arch}
                  onChange={(e) => setArch(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                >
                  <option value="x64">x64</option>
                  <option value="arm64">arm64</option>
                  <option value="universal">universal</option>
                  <option value="any">通用</option>
                </select>
              </div>
            </div>

            {mode === 'local' ? (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  选择安装包（支持 exe / msi / zip / 7z / tar.gz / dmg / deb / AppImage / apk，上限 512MB）
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                />
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-input bg-card px-4 py-3 text-sm transition-colors hover:border-primary/60 hover:bg-muted/30"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FileArchive className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate text-xs text-foreground">
                      {selectedFile
                        ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                        : '点击选择本地安装包文件...'}
                    </span>
                  </div>
                  <Button type="button" variant="outline" size="sm">
                    选择文件
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">外部下载直链 *</label>
                    <Input
                      value={externalUrl}
                      onChange={(e) => setExternalUrl(e.target.value)}
                      placeholder="https://github.com/.../releases/download/..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">展示文件名（可选）</label>
                    <Input
                      value={externalFileName}
                      onChange={(e) => setExternalFileName(e.target.value)}
                      placeholder="App-v1.0.0-win-x64.exe"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[140px_minmax(0,1fr)]">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">文件大小 MB（可选）</label>
                    <Input
                      type="number"
                      min={0}
                      step="0.1"
                      value={externalSizeMb}
                      onChange={(e) => setExternalSizeMb(e.target.value)}
                      placeholder="如 24.5"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      SHA-256 校验码（可选，64 位十六进制）
                    </label>
                    <Input
                      maxLength={64}
                      value={externalSha256}
                      onChange={(e) => setExternalSha256(e.target.value)}
                      placeholder="选填，便于访客校验安装包完整性"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">更新日志（Changelog）</label>
              <Textarea
                rows={2}
                value={changelog}
                onChange={(e) => setChangelog(e.target.value)}
                placeholder="例如：修复高分屏缩放问题，优化启动速度"
              />
            </div>

            {submitting && mode === 'local' && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                  <span>正在流式上传并计算 SHA-256...</span>
                  <span>{progress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={isLatest} onCheckedChange={setIsLatest} />
                标记为该平台/架构最新版本
              </label>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting && <Loader2 className="size-3.5 animate-spin" />}
                {submitting ? '上传发布中...' : '发布此版本'}
              </Button>
            </div>
          </form>

          {/* 已发布版本列表 */}
          <div>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              已发布版本 ({app.releases.length})
            </h3>

            {app.releases.length === 0 ? (
              <div className="rounded-lg border border-border bg-card">
                <EmptyState
                  icon={<FileArchive className="size-5" />}
                  title="还没有上传任何安装包"
                  description="使用上方表单上传第一个安装包或配置外链，前台下载中心将立即展示。"
                />
              </div>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {app.releases.map((rel) => (
                  <li
                    key={rel.id}
                    className={`group space-y-2 p-4 transition-colors hover:bg-muted/30 ${
                      rel.isVisible ? '' : 'opacity-60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-sm font-semibold">{rel.version}</span>
                          {rel.isLatest && <ToneBadge tone="success">最新</ToneBadge>}
                          <ToneBadge tone="info">
                            {PLATFORM_LABELS[rel.platform] ?? rel.platform} · {rel.arch}
                          </ToneBadge>
                          <ToneBadge tone="neutral">
                            {rel.sourceType === 'local' ? '本地托管' : '外链'}
                          </ToneBadge>
                        </div>
                        <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
                          {rel.fileName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                          {rel.fileSize > 0 ? `${formatBytes(rel.fileSize)} · ` : ''}
                          已下载 {rel.downloadCount} 次 ·{' '}
                          {new Date(rel.createdAt).toLocaleString('zh-CN')}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button variant="ghost" size="sm" onClick={() => setEditing(rel)}>
                          编辑
                        </Button>
                        <Tooltip content="测试下载" side="left">
                          <Button variant="ghost" size="icon" aria-label="测试下载" asChild>
                            <a href={`/api/admin/downloads/${rel.id}`}>
                              <Download className="size-3.5" />
                            </a>
                          </Button>
                        </Tooltip>
                        <Tooltip content={rel.isVisible ? '设为隐藏' : '公开下载'} side="left">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="切换可见状态"
                            onClick={() => void handleToggleVisible(rel)}
                          >
                            {rel.isVisible ? (
                              <Eye className="size-3.5" />
                            ) : (
                              <EyeOff className="size-3.5" />
                            )}
                          </Button>
                        </Tooltip>
                        <Tooltip content="删除版本" side="left">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="删除版本"
                            className="text-destructive hover:text-destructive"
                            onClick={() => void handleDelete(rel)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </Tooltip>
                      </div>
                    </div>

                    {rel.sha256 && (
                      <div className="flex items-center justify-between gap-2 rounded bg-muted/50 px-2.5 py-1">
                        <code className="truncate text-[11px] text-muted-foreground">
                          SHA-256: {rel.sha256}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopySha(rel)}
                          className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          {copiedId === rel.id ? (
                            <Check className="size-3" />
                          ) : (
                            <Copy className="size-3" />
                          )}
                          复制
                        </button>
                      </div>
                    )}

                    {editing?.id === rel.id && (
                      <div className="space-y-3 border-t border-border pt-3">
                        <div className="grid grid-cols-3 gap-2">
                          <Input
                            aria-label="版本号"
                            maxLength={64}
                            value={editing.version}
                            onChange={(e) => setEditing({ ...editing, version: e.target.value })}
                          />
                          <select
                            aria-label="目标平台"
                            value={editing.platform}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                platform: e.target.value as SoftwareRelease['platform'],
                              })
                            }
                            className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-xs"
                          >
                            <option value="windows">Windows</option>
                            <option value="macos">macOS</option>
                            <option value="linux">Linux</option>
                            <option value="android">Android</option>
                            <option value="ios">iOS</option>
                            <option value="all">全平台</option>
                          </select>
                          <select
                            aria-label="架构"
                            value={editing.arch}
                            onChange={(e) => setEditing({ ...editing, arch: e.target.value })}
                            className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-xs"
                          >
                            <option value="x64">x64</option>
                            <option value="arm64">arm64</option>
                            <option value="universal">universal</option>
                            <option value="any">通用</option>
                          </select>
                        </div>
                        <Textarea
                          aria-label="更新日志"
                          placeholder="更新日志"
                          value={editing.changelog}
                          onChange={(e) => setEditing({ ...editing, changelog: e.target.value })}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <label className="flex items-center gap-2 text-muted-foreground">
                            <Switch
                              checked={editing.isLatest}
                              onCheckedChange={(v) => setEditing({ ...editing, isLatest: v })}
                            />
                            标记为该平台/架构最新版本
                          </label>
                          <div className="flex items-center gap-2">
                            <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
                              取消
                            </Button>
                            <Button
                              size="sm"
                              disabled={submitting || !editing.version.trim()}
                              onClick={async () => {
                                setSubmitting(true);
                                try {
                                  await adminApi.updateRelease(rel.id, {
                                    version: editing.version,
                                    platform: editing.platform,
                                    arch: editing.arch,
                                    changelog: editing.changelog,
                                    isLatest: editing.isLatest,
                                  });
                                  setEditing(null);
                                  onChanged();
                                  toast.success('版本已更新');
                                } catch (err) {
                                  toast.error(err instanceof Error ? err.message : '更新失败');
                                } finally {
                                  setSubmitting(false);
                                }
                              }}
                            >
                              保存版本
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </SheetContent>
    </Dialog>
  );
}
