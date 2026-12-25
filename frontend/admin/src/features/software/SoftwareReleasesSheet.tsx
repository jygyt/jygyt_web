import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  Link2,
  Loader2,
  PauseCircle,
  Radio,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch, Tooltip } from '@/components/ui/controls';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { EmptyState, ToneBadge } from '@/components/ui/primitives';
import { UpdateIntegrationCard } from '@/features/software/UpdateIntegrationCard';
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

const BASE_ARCH_OPTIONS = [
  { value: 'universal', label: 'universal' },
  { value: 'arm64', label: 'arm64' },
  { value: 'armv7', label: 'armv7' },
  { value: 'x64', label: 'x64' },
  { value: 'any', label: 'any（通用）' },
] as const;

interface EditDraft {
  id: number;
  version: string;
  versionCodeText: string;
  platform: SoftwareRelease['platform'];
  arch: string;
  channel: 'stable' | 'beta';
  changelog: string;
  isLatest: boolean;
  updateEnabled: boolean;
  forceUpdate: boolean;
  minSupportedCodeText: string;
  originalMinSupportedCode: number | null;
}

function parsePositiveInt32(
  raw: string,
  label: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: `${label} 必须为大于 0 的整数` };
  }
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 2_147_483_647) {
    return { ok: false, error: `${label} 必须为 1 至 2147483647 之间的整数` };
  }
  return { ok: true, value: n };
}

function checkUrlProtocol(raw: string, requireHttps: boolean): boolean {
  try {
    const parsed = new URL(raw.trim());
    return requireHttps
      ? parsed.protocol === 'https:'
      : parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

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
  const uploadAbortRef = useRef<AbortController | null>(null);

  const [mode, setMode] = useState<'local' | 'external'>('local');
  const [channel, setChannel] = useState<'stable' | 'beta'>('stable');
  const [version, setVersion] = useState('');
  const [versionCodeText, setVersionCodeText] = useState('');
  const [platform, setPlatform] = useState<SoftwareRelease['platform']>('windows');
  const [arch, setArch] = useState('x64');
  const [changelog, setChangelog] = useState('');
  const [isLatest, setIsLatest] = useState(true);
  const [updateEnabled, setUpdateEnabled] = useState(true);
  const [forceUpdate, setForceUpdate] = useState(false);
  const [minSupportedCodeText, setMinSupportedCodeText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [externalUrl, setExternalUrl] = useState('');
  const [externalFileName, setExternalFileName] = useState('');
  const [externalSizeMb, setExternalSizeMb] = useState('');
  const [externalSha256, setExternalSha256] = useState('');

  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyReleaseId, setBusyReleaseId] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const isApkSelected =
    mode === 'local' && selectedFile !== null && selectedFile.name.toLowerCase().endsWith('.apk');

  // Abort any in-flight upload on close or unmount and reset form state
  useEffect(() => {
    if (!open && uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
    }
    setMode('local');
    setChannel('stable');
    setVersion('');
    setVersionCodeText('');
    setPlatform('windows');
    setArch('x64');
    setChangelog('');
    setIsLatest(true);
    setUpdateEnabled(true);
    setForceUpdate(false);
    setMinSupportedCodeText('');
    setSelectedFile(null);
    setExternalUrl('');
    setExternalFileName('');
    setExternalSizeMb('');
    setExternalSha256('');
    setEditDraft(null);
    setBusyReleaseId(null);
    setProgress(0);
    setCopiedId(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [open, app?.id]);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
    };
  }, []);

  if (!app) return null;

  const resetForm = () => {
    setVersion('');
    setVersionCodeText('');
    setSelectedFile(null);
    setExternalUrl('');
    setExternalFileName('');
    setExternalSizeMb('');
    setExternalSha256('');
    setChangelog('');
    setForceUpdate(false);
    setMinSupportedCodeText('');
    setUpdateEnabled(mode === 'local');
    if (arch === 'auto') {
      setArch(platform === 'android' ? 'universal' : 'x64');
    }
    setProgress(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleModeChange = (next: 'local' | 'external') => {
    setMode(next);
    setUpdateEnabled(next === 'local');
    if (next === 'external' && arch === 'auto') {
      setArch(platform === 'android' ? 'universal' : 'x64');
    } else if (
      next === 'local' &&
      selectedFile !== null &&
      selectedFile.name.toLowerCase().endsWith('.apk')
    ) {
      setPlatform('android');
      setArch('auto');
    }
  };

  const handleFileSelected = (file: File | null) => {
    setSelectedFile(file);
    if (file && file.name.toLowerCase().endsWith('.apk')) {
      setPlatform('android');
      setArch('auto');
    } else if (arch === 'auto') {
      setArch('x64');
    }
  };

  const handleCancelUpload = () => {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
      toast.info('已取消安装包上传');
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();

    const verTrim = version.trim();
    if (!verTrim && !isApkSelected) {
      toast.error('请输入版本号（如 v1.0.0）');
      return;
    }

    const parsedCode = parsePositiveInt32(versionCodeText, 'versionCode');
    if (!parsedCode.ok) {
      toast.error(parsedCode.error);
      return;
    }

    const parsedMinCode = parsePositiveInt32(minSupportedCodeText, '最低兼容 versionCode');
    if (!parsedMinCode.ok) {
      toast.error(parsedMinCode.error);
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
        if (verTrim) fd.append('version', verTrim);
        if (parsedCode.value !== null) fd.append('versionCode', String(parsedCode.value));
        fd.append('platform', platform);
        fd.append('arch', arch);
        fd.append('channel', channel);
        fd.append('changelog', changelog.trim());
        fd.append('isLatest', String(isLatest));
        fd.append('updateEnabled', String(updateEnabled));
        fd.append('forceUpdate', String(forceUpdate));
        if (parsedMinCode.value !== null) {
          fd.append('minSupportedCode', String(parsedMinCode.value));
        }
        fd.append('file', selectedFile);

        const controller = new AbortController();
        uploadAbortRef.current = controller;
        const created = await adminApi.uploadSoftwareRelease(
          app.id,
          fd,
          (p) => setProgress(p),
          controller.signal,
        );
        uploadAbortRef.current = null;
        toast.success(
          `版本 ${created.version}${created.versionCode ? ` (#${created.versionCode})` : ''} 已上传并自动计算 SHA-256`,
        );
      } else {
        const urlTrim = externalUrl.trim();
        if (!urlTrim || !checkUrlProtocol(urlTrim, false)) {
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
        if (updateEnabled) {
          if (!checkUrlProtocol(urlTrim, true)) {
            toast.error('外链启用自动更新时，下载链接必须以 https:// 开头');
            setSubmitting(false);
            return;
          }
          if (!/^[0-9a-f]{64}$/.test(shaClean)) {
            toast.error('外链启用自动更新时，必须填写 64 位十六进制 SHA-256');
            setSubmitting(false);
            return;
          }
          if (parsedCode.value === null) {
            toast.error('外链启用自动更新时，必须填写大于 0 的 versionCode');
            setSubmitting(false);
            return;
          }
        }
        const parsedMb = externalSizeMb.trim() ? Number(externalSizeMb.trim()) : 0;
        if (externalSizeMb.trim() && (!Number.isFinite(parsedMb) || parsedMb < 0)) {
          toast.error('文件大小（MB）格式不正确');
          setSubmitting(false);
          return;
        }

        const payload: Record<string, unknown> = {
          version: verTrim,
          platform,
          arch,
          channel,
          externalUrl: urlTrim,
          fileName: externalFileName.trim() || undefined,
          fileSize: parsedMb > 0 ? Math.round(parsedMb * 1024 * 1024) : 0,
          sha256: shaClean || undefined,
          changelog: changelog.trim(),
          isLatest,
          updateEnabled,
          forceUpdate,
        };
        if (parsedCode.value !== null) payload.versionCode = parsedCode.value;
        if (parsedMinCode.value !== null) payload.minSupportedCode = parsedMinCode.value;

        await adminApi.createExternalRelease(app.id, payload);
        toast.success(`外链版本 ${verTrim} 已发布`);
      }
      resetForm();
      onChanged();
    } catch (err) {
      if (err instanceof Error && err.message === '上传已取消') {
        setProgress(0);
      } else {
        toast.error(err instanceof Error ? err.message : '发布失败');
      }
    } finally {
      uploadAbortRef.current = null;
      setSubmitting(false);
    }
  };

  const handleToggleVisible = async (rel: SoftwareRelease) => {
    setBusyReleaseId(rel.id);
    try {
      await adminApi.updateRelease(rel.id, { isVisible: !rel.isVisible });
      toast.success(rel.isVisible ? '已隐藏该版本' : '已公开该版本');
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusyReleaseId(null);
    }
  };

  const handleToggleUpdateEnabled = async (rel: SoftwareRelease) => {
    setBusyReleaseId(rel.id);
    try {
      await adminApi.updateRelease(rel.id, { updateEnabled: !rel.updateEnabled });
      toast.success(rel.updateEnabled ? '已暂停该版本的自动更新推送' : '已恢复该版本的自动更新推送');
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '切换推送状态失败');
    } finally {
      setBusyReleaseId(null);
    }
  };

  const handlePromote = async (rel: SoftwareRelease) => {
    const label = `${rel.version}${rel.versionCode != null ? ` (#${rel.versionCode})` : ''}`;
    if (
      !window.confirm(
        `确认将测试版 ${label} 晋升为正式版（stable）吗？\n\n晋升后将移入正式通道、设为该平台/架构最新版本并启用正式自动更新推送。`,
      )
    ) {
      return;
    }
    setBusyReleaseId(rel.id);
    try {
      await adminApi.promoteRelease(rel.id, { updateEnabled: true });
      toast.success(`版本 ${label} 已晋升为正式版并启用推送`);
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '晋升失败');
    } finally {
      setBusyReleaseId(null);
    }
  };

  const handleStartEdit = (rel: SoftwareRelease) => {
    setEditDraft({
      id: rel.id,
      version: rel.version,
      versionCodeText: rel.versionCode != null ? String(rel.versionCode) : '',
      platform: rel.platform,
      arch: rel.arch,
      channel: rel.channel,
      changelog: rel.changelog,
      isLatest: rel.isLatest,
      updateEnabled: rel.updateEnabled,
      forceUpdate: rel.forceUpdate,
      minSupportedCodeText: rel.minSupportedCode != null ? String(rel.minSupportedCode) : '',
      originalMinSupportedCode: rel.minSupportedCode,
    });
  };

  const handleSaveEdit = async (rel: SoftwareRelease) => {
    if (!editDraft || editDraft.id !== rel.id) return;
    const verTrim = editDraft.version.trim();
    if (!verTrim) {
      toast.error('版本号不能为空');
      return;
    }
    const parsedCode = parsePositiveInt32(editDraft.versionCodeText, 'versionCode');
    if (!parsedCode.ok) {
      toast.error(parsedCode.error);
      return;
    }
    const parsedMinCode = parsePositiveInt32(editDraft.minSupportedCodeText, '最低兼容 versionCode');
    if (!parsedMinCode.ok) {
      toast.error(parsedMinCode.error);
      return;
    }

    if (rel.sourceType === 'external' && editDraft.updateEnabled) {
      if (!checkUrlProtocol(rel.filePath, true)) {
        toast.error('外链启用自动更新时，下载链接必须为 https://');
        return;
      }
      if (!/^[0-9a-f]{64}$/i.test(rel.sha256)) {
        toast.error('该外链缺少合法的 64 位 SHA-256，无法启用自动更新推送');
        return;
      }
      if (parsedCode.value === null && rel.versionCode == null) {
        toast.error('外链启用自动更新时，必须填写大于 0 的 versionCode');
        return;
      }
    }

    const payload: Record<string, unknown> = {
      version: verTrim,
      platform: editDraft.platform,
      arch: editDraft.arch.trim(),
      channel: editDraft.channel,
      changelog: editDraft.changelog,
      isLatest: editDraft.isLatest,
      updateEnabled: editDraft.updateEnabled,
      forceUpdate: editDraft.forceUpdate,
    };
    if (parsedCode.value !== null) {
      payload.versionCode = parsedCode.value;
    }
    if (parsedMinCode.value === null && editDraft.originalMinSupportedCode !== null) {
      payload.clearMinSupportedCode = true;
    } else if (parsedMinCode.value !== null) {
      payload.minSupportedCode = parsedMinCode.value;
    }

    setSubmitting(true);
    try {
      await adminApi.updateRelease(rel.id, payload);
      setEditDraft(null);
      onChanged();
      toast.success('版本已更新');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新失败');
    } finally {
      setSubmitting(false);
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
      if (editDraft?.id === rel.id) setEditDraft(null);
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
            支持上传安装包（最高 512MB，APK 自动解析清单并识别 ABI）或添加外部直链；支持正式/测试双通道灰度晋升与强制更新策略。
          </DialogDescription>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* 自动更新接入与在线测试卡片 */}
          <UpdateIntegrationCard app={app} />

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
                  onClick={() => handleModeChange('local')}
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
                  onClick={() => handleModeChange('external')}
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

            {mode === 'local' && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  选择安装包（支持 exe / msi / zip / 7z / tar.gz / dmg / deb / AppImage / apk，上限 512MB）
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => handleFileSelected(e.target.files?.[0] ?? null)}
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
                {isApkSelected && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    已识别 Android APK：已自动切换为 android / 自动识别 ABI，版本号与构建号留空将从清单自动解析
                    {app.packageName ? `（并校验包名 ${app.packageName}）` : ''}。
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  {isApkSelected ? '版本号（可选，留空自动解析）' : '版本号 *'}
                </label>
                <Input
                  maxLength={64}
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder={isApkSelected ? '留空自动从 APK 解析' : 'v1.0.0'}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  {mode === 'external' && updateEnabled
                    ? '构建号 versionCode *'
                    : isApkSelected
                      ? '构建号 versionCode（留空自动解析）'
                      : '构建号 versionCode（可选）'}
                </label>
                <Input
                  type="number"
                  min={1}
                  step={1}
                  value={versionCodeText}
                  onChange={(e) => setVersionCodeText(e.target.value)}
                  placeholder={isApkSelected ? '留空自动从 APK 解析' : '递增正整数，如 12'}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">发布通道</label>
                <select
                  aria-label="发布通道"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as 'stable' | 'beta')}
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                >
                  <option value="stable">正式版 (stable)</option>
                  <option value="beta">测试版 (beta)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">目标平台</label>
                <select
                  aria-label="目标平台"
                  value={platform}
                  onChange={(e) => {
                    const next = e.target.value as SoftwareRelease['platform'];
                    setPlatform(next);
                    if (next !== 'android' && arch === 'auto') {
                      setArch(next === 'all' ? 'any' : 'x64');
                    }
                  }}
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
                  aria-label="架构"
                  value={arch}
                  onChange={(e) => setArch(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                >
                  {isApkSelected && <option value="auto">auto（APK 自动识别）</option>}
                  {BASE_ARCH_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {mode === 'external' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      外部下载直链 *
                    </label>
                    <Input
                      value={externalUrl}
                      onChange={(e) => setExternalUrl(e.target.value)}
                      placeholder="https://github.com/.../releases/download/..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      展示文件名（可选）
                    </label>
                    <Input
                      maxLength={200}
                      value={externalFileName}
                      onChange={(e) => setExternalFileName(e.target.value)}
                      placeholder="App-v1.0.0-win-x64.exe"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[140px_minmax(0,1fr)]">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      文件大小 MB（可选）
                    </label>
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
                      {updateEnabled
                        ? 'SHA-256 校验码 *（64 位十六进制）'
                        : 'SHA-256 校验码（可选，64 位十六进制）'}
                    </label>
                    <Input
                      maxLength={64}
                      value={externalSha256}
                      onChange={(e) => setExternalSha256(e.target.value)}
                      placeholder="便于访客及客户端校验安装包完整性"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                更新日志（Changelog）
              </label>
              <Textarea
                rows={2}
                maxLength={10000}
                value={changelog}
                onChange={(e) => setChangelog(e.target.value)}
                placeholder="例如：修复高分屏缩放问题，优化启动速度"
              />
            </div>

            {/* 更新策略 */}
            <div className="space-y-3 rounded-md border border-border bg-card/60 p-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="flex items-center justify-between gap-2 text-xs text-foreground">
                  <span>启用自动更新推送</span>
                  <Switch checked={updateEnabled} onCheckedChange={setUpdateEnabled} />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs text-foreground">
                  <span>强制更新</span>
                  <Switch checked={forceUpdate} onCheckedChange={setForceUpdate} />
                </label>
              </div>

              {mode === 'external' && updateEnabled && (
                <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    外链启用自动更新时，必须同时满足：下载链接使用{' '}
                    <code className="font-mono">https://</code>、填写 64 位十六进制{' '}
                    <code className="font-mono">SHA-256</code>、填写大于 0 的{' '}
                    <code className="font-mono">versionCode</code>。
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[200px_minmax(0,1fr)] sm:items-center">
                <label className="text-xs text-muted-foreground">
                  最低兼容构建号（minSupportedCode）
                </label>
                <Input
                  type="number"
                  min={1}
                  step={1}
                  value={minSupportedCodeText}
                  onChange={(e) => setMinSupportedCodeText(e.target.value)}
                  placeholder="可选，低于此构建号的旧客户端将触发强更"
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            {submitting && mode === 'local' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                  <span>正在流式上传并计算 SHA-256... ({progress}%)</span>
                  <button
                    type="button"
                    onClick={handleCancelUpload}
                    className="inline-flex items-center gap-1 text-destructive hover:underline"
                  >
                    <XCircle className="size-3.5" />
                    取消上传
                  </button>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={isLatest} onCheckedChange={setIsLatest} />
                标记为该平台/架构/通道最新版本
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
                {app.releases.map((rel) => {
                  const isBusy = busyReleaseId === rel.id;
                  const isEditingThis = editDraft?.id === rel.id;
                  const archOptions = BASE_ARCH_OPTIONS.some((o) => o.value === rel.arch)
                    ? BASE_ARCH_OPTIONS
                    : ([...BASE_ARCH_OPTIONS, { value: rel.arch, label: rel.arch }] as const);

                  return (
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
                            {rel.versionCode != null && (
                              <ToneBadge tone="neutral" className="font-mono">
                                #{rel.versionCode}
                              </ToneBadge>
                            )}
                            {rel.channel === 'beta' ? (
                              <ToneBadge tone="warning">Beta</ToneBadge>
                            ) : (
                              <ToneBadge tone="info">正式</ToneBadge>
                            )}
                            {rel.isLatest && <ToneBadge tone="success">最新</ToneBadge>}
                            {rel.forceUpdate && <ToneBadge tone="error">强制更新</ToneBadge>}
                            {rel.minSupportedCode != null && (
                              <ToneBadge tone="warning" className="font-mono">
                                最低兼容 #{rel.minSupportedCode}
                              </ToneBadge>
                            )}
                            <ToneBadge tone="neutral">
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
                          <Button variant="ghost" size="sm" onClick={() => handleStartEdit(rel)}>
                            编辑
                          </Button>
                          <Tooltip content="测试下载" side="left">
                            <Button variant="ghost" size="icon" aria-label="测试下载" asChild>
                              <a
                                href={`/api/admin/downloads/${rel.id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <Download className="size-3.5" />
                              </a>
                            </Button>
                          </Tooltip>
                          <Tooltip content={rel.isVisible ? '设为隐藏' : '公开下载'} side="left">
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={isBusy}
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

                      {/* Quick delivery toggle & Beta promote bar */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleUpdateEnabled(rel)}
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                              rel.updateEnabled
                                ? 'bg-emerald-100 text-emerald-700 ring-1 ring-emerald-500/30 hover:bg-emerald-200/70 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-zinc-100 text-zinc-700 ring-1 ring-zinc-500/30 hover:bg-zinc-200/70 dark:bg-zinc-800 dark:text-zinc-300'
                            }`}
                          >
                            {rel.updateEnabled ? (
                              <Radio className="size-3" />
                            ) : (
                              <PauseCircle className="size-3" />
                            )}
                            {rel.updateEnabled ? '推送中（点击暂停）' : '暂停推送（点击恢复）'}
                          </button>

                          {rel.channel === 'beta' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => void handlePromote(rel)}
                              className="h-6 px-2 text-[11px]"
                            >
                              <ArrowUpCircle className="size-3" />
                              晋升正式版
                            </Button>
                          )}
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

                      {isEditingThis && editDraft && (
                        <div className="space-y-3 border-t border-border pt-3">
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <div className="space-y-1">
                              <label className="text-[11px] text-muted-foreground">版本号</label>
                              <Input
                                aria-label="版本号"
                                maxLength={64}
                                value={editDraft.version}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, version: e.target.value })
                                }
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] text-muted-foreground">
                                versionCode
                              </label>
                              <Input
                                aria-label="versionCode"
                                type="number"
                                min={1}
                                step={1}
                                value={editDraft.versionCodeText}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, versionCodeText: e.target.value })
                                }
                                placeholder="正整数"
                                className="font-mono text-xs"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] text-muted-foreground">通道</label>
                              <select
                                aria-label="编辑通道"
                                value={editDraft.channel}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    channel: e.target.value as 'stable' | 'beta',
                                  })
                                }
                                className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-xs"
                              >
                                <option value="stable">正式版 (stable)</option>
                                <option value="beta">测试版 (beta)</option>
                              </select>
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] text-muted-foreground">平台</label>
                              <select
                                aria-label="目标平台"
                                value={editDraft.platform}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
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
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div className="space-y-1">
                              <label className="text-[11px] text-muted-foreground">架构</label>
                              <select
                                aria-label="架构"
                                value={editDraft.arch}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, arch: e.target.value })
                                }
                                className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-xs"
                              >
                                {archOptions.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] text-muted-foreground">
                                最低兼容构建号（留空可清除）
                              </label>
                              <Input
                                aria-label="最低兼容构建号"
                                type="number"
                                min={1}
                                step={1}
                                value={editDraft.minSupportedCodeText}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    minSupportedCodeText: e.target.value,
                                  })
                                }
                                placeholder="留空表示不限制"
                                className="font-mono text-xs"
                              />
                            </div>
                          </div>

                          <Textarea
                            aria-label="更新日志"
                            maxLength={10000}
                            placeholder="更新日志"
                            value={editDraft.changelog}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, changelog: e.target.value })
                            }
                          />

                          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                            <label className="flex items-center gap-1.5">
                              <Switch
                                checked={editDraft.isLatest}
                                onCheckedChange={(v) => setEditDraft({ ...editDraft, isLatest: v })}
                              />
                              最新
                            </label>
                            <label className="flex items-center gap-1.5">
                              <Switch
                                checked={editDraft.updateEnabled}
                                onCheckedChange={(v) =>
                                  setEditDraft({ ...editDraft, updateEnabled: v })
                                }
                              />
                              自动更新推送
                            </label>
                            <label className="flex items-center gap-1.5">
                              <Switch
                                checked={editDraft.forceUpdate}
                                onCheckedChange={(v) =>
                                  setEditDraft({ ...editDraft, forceUpdate: v })
                                }
                              />
                              强制更新
                            </label>
                          </div>

                          {rel.sourceType === 'external' && editDraft.updateEnabled && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-300">
                              外链版本启用自动更新要求原链接为 https://、已有 64 位 SHA-256 且填写正整数
                              versionCode。
                            </p>
                          )}

                          <div className="flex items-center justify-end gap-2">
                            <Button size="sm" variant="outline" onClick={() => setEditDraft(null)}>
                              取消
                            </Button>
                            <Button
                              size="sm"
                              disabled={submitting || !editDraft.version.trim()}
                              onClick={() => void handleSaveEdit(rel)}
                            >
                              保存版本
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </SheetContent>
    </Dialog>
  );
}
