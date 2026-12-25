import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Loader2,
  Play,
  Radio,
  Terminal,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToneBadge } from '@/components/ui/primitives';
import {
  adminApi,
  type CheckUpdateResult,
  type SoftwareApp,
  type SoftwareRelease,
} from '@/lib/api';
import { formatBytes } from '@/lib/utils';

type Platform = SoftwareRelease['platform'];

function defaultArchForPlatform(platform: Platform): string {
  if (platform === 'android' || platform === 'ios') return 'arm64';
  if (platform === 'all') return 'any';
  return 'x64';
}

interface UpdateIntegrationCardProps {
  app: SoftwareApp;
}

export function UpdateIntegrationCard({ app }: UpdateIntegrationCardProps) {
  const initialPlatform: Platform = app.releases[0]?.platform ?? 'android';

  const [expanded, setExpanded] = useState(false);
  const [simPlatform, setSimPlatform] = useState<Platform>(initialPlatform);
  const [simChannel, setSimChannel] = useState<'stable' | 'beta'>('stable');
  const [simArch, setSimArch] = useState(() => defaultArchForPlatform(initialPlatform));
  const [simCode, setSimCode] = useState('1');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<CheckUpdateResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const nextPlatform: Platform = app.releases[0]?.platform ?? 'android';
    setSimPlatform(nextPlatform);
    setSimArch(defaultArchForPlatform(nextPlatform));
    setSimChannel('stable');
    setSimCode('1');
    setTestResult(null);
    setTestError(null);
    setCopiedKey(null);
  }, [app.id]);

  const origin = window.location.origin;
  const parsedCode = Number.parseInt(simCode.trim(), 10);
  const effectiveCode = Number.isInteger(parsedCode) && parsedCode > 0 ? parsedCode : 1;
  const effectiveArch = simArch.trim() || 'any';

  const checkUpdateUrl = `${origin}/api/public/software/${app.slug}/check-update?platform=${simPlatform}&arch=${encodeURIComponent(effectiveArch)}&channel=${simChannel}&versionCode=${effectiveCode}`;
  const curlPublishCmd = `curl -X POST "${origin}/api/publish/software/${app.slug}/releases" -H "Authorization: Bearer <YOUR_PUBLISH_TOKEN>" -F "channel=beta" -F "file=@app-release.apk" -F "changelog=修复若干问题"`;

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success(`已复制${label}`);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      window.prompt(`复制${label}`, text);
    }
  };

  const handlePlatformChange = (next: Platform) => {
    setSimPlatform(next);
    setSimArch(defaultArchForPlatform(next));
  };

  const handleRunTest = async () => {
    const trimmed = simCode.trim();
    if (!/^\d+$/.test(trimmed) || Number(trimmed) <= 0 || Number(trimmed) > 2_147_483_647) {
      setTestResult(null);
      setTestError('当前 versionCode 必须为大于 0 的 32 位整数');
      return;
    }

    setTesting(true);
    setTestError(null);
    try {
      const res = await adminApi.checkPublicUpdate(app.slug, {
        platform: simPlatform,
        versionCode: Number(trimmed),
        arch: simArch.trim() || undefined,
        channel: simChannel,
      });
      setTestResult(res);
    } catch (err) {
      setTestResult(null);
      setTestError(err instanceof Error ? err.message : '检查更新请求失败');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Radio className="size-4 shrink-0 text-primary" />
          <span className="text-xs font-semibold text-foreground">自动更新接入与在线测试</span>
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
            {app.slug}
          </code>
          {app.packageName && (
            <ToneBadge tone="info" className="font-mono">
              {app.packageName}
            </ToneBadge>
          )}
        </div>
        <span className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
          {expanded ? '收起' : '展开'}
          {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </span>
      </button>

      {expanded && (
        <div className="space-y-4 border-t border-border bg-muted/10 p-4">
          {/* App identity & quick copy */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>应用标识：</span>
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
              {app.slug}
            </code>
            {app.packageName ? (
              <>
                <span className="ml-2">已绑定包名：</span>
                <ToneBadge tone="info" className="font-mono">
                  {app.packageName}
                </ToneBadge>
              </>
            ) : (
              <span className="ml-2 text-[11px] text-muted-foreground">
                未绑定 Android 包名（可在编辑软件信息中按需开启防错校验）
              </span>
            )}
          </div>

          <p className="text-[11px] text-muted-foreground">
            完整第三方对接协议（ABI 归一化、ETag/304、Range 续传、外链 307 安全校验与多端/CI 接入示例）详见仓库文档{' '}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10.5px] text-foreground">
              docs/APP_UPDATE_INTEGRATION.md
            </code>
            。
          </p>

          {/* check-update URL */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-muted-foreground">
                客户端检查更新接口（GET）
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-[11px]"
                onClick={() => void copyText('url', checkUpdateUrl, '检查更新地址')}
              >
                {copiedKey === 'url' ? <Check className="size-3" /> : <Copy className="size-3" />}
                复制地址
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-md border border-border bg-card px-3 py-2 font-mono text-[11px] leading-relaxed text-foreground">
              {checkUpdateUrl}
            </pre>
          </div>

          {/* CI curl publish command */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Terminal className="size-3.5" />
                CI / 脚本自动发版示例（POST · 需发布令牌）
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-[11px]"
                onClick={() => void copyText('curl', curlPublishCmd, 'curl 发版命令')}
              >
                {copiedKey === 'curl' ? <Check className="size-3" /> : <Copy className="size-3" />}
                复制命令
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-md border border-border bg-card px-3 py-2 font-mono text-[11px] leading-relaxed text-foreground">
              {curlPublishCmd}
            </pre>
            <p className="text-[11px] text-muted-foreground">
              发布令牌请前往「系统设置 → 安全与会话」创建；CI 接口默认推送至{' '}
              <code className="font-mono">beta</code> 通道并自动启用更新推送。
            </p>
          </div>

          {/* Inline client simulator */}
          <div className="space-y-3 rounded-md border border-border bg-card p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">模拟客户端检查</span>
              <span className="text-[11px] text-muted-foreground">
                直连公开接口实时验证版本策略
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">平台</label>
                <select
                  aria-label="模拟平台"
                  value={simPlatform}
                  onChange={(e) => handlePlatformChange(e.target.value as Platform)}
                  className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="android">android</option>
                  <option value="windows">windows</option>
                  <option value="macos">macos</option>
                  <option value="linux">linux</option>
                  <option value="ios">ios</option>
                  <option value="all">all</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">通道</label>
                <select
                  aria-label="模拟通道"
                  value={simChannel}
                  onChange={(e) => setSimChannel(e.target.value as 'stable' | 'beta')}
                  className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="stable">stable</option>
                  <option value="beta">beta</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">架构（arch）</label>
                <Input
                  aria-label="模拟架构"
                  value={simArch}
                  onChange={(e) => setSimArch(e.target.value)}
                  placeholder="arm64 / x64"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">当前 versionCode</label>
                <Input
                  aria-label="模拟 versionCode"
                  type="number"
                  min={1}
                  step={1}
                  value={simCode}
                  onChange={(e) => setSimCode(e.target.value)}
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                disabled={testing}
                onClick={() => void handleRunTest()}
              >
                {testing ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Play className="size-3.5" />
                )}
                立即测试
              </Button>
            </div>

            {testError && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {testError}
              </div>
            )}

            {testResult && (
              <div className="space-y-2.5 rounded-md border border-border bg-muted/30 p-3 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <ToneBadge tone={testResult.hasUpdate ? 'success' : 'neutral'}>
                    {testResult.hasUpdate ? '有更新' : '已是最新'}
                  </ToneBadge>
                  {testResult.forceUpdate && <ToneBadge tone="error">强制更新</ToneBadge>}
                  <ToneBadge tone={testResult.channel === 'beta' ? 'warning' : 'info'}>
                    {testResult.channel === 'beta' ? 'Beta 通道' : '正式通道'}
                  </ToneBadge>
                  {testResult.latestVersion && (
                    <span className="font-mono font-semibold text-foreground">
                      {testResult.latestVersion}
                      {testResult.versionCode != null ? ` (#${testResult.versionCode})` : ''}
                    </span>
                  )}
                </div>

                {testResult.releaseId == null ? (
                  <p className="text-[11px] text-muted-foreground">
                    当前条件下没有符合自动更新要求的可推送版本（需公开、已启用推送、含正整数
                    versionCode 与 64 位 SHA-256；外链需为 https://）。
                  </p>
                ) : (
                  <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-[11px] sm:grid-cols-2">
                    <div className="flex items-center gap-1.5">
                      <dt className="shrink-0 text-muted-foreground">平台/架构：</dt>
                      <dd className="font-mono text-foreground">
                        {testResult.platform} · {testResult.arch}
                      </dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <dt className="shrink-0 text-muted-foreground">安装包大小：</dt>
                      <dd className="font-mono text-foreground">
                        {testResult.fileSize != null && testResult.fileSize > 0
                          ? formatBytes(testResult.fileSize)
                          : '未知'}
                      </dd>
                    </div>
                    {testResult.minSupportedCode != null && (
                      <div className="flex items-center gap-1.5">
                        <dt className="shrink-0 text-muted-foreground">最低兼容构建号：</dt>
                        <dd className="font-mono text-foreground">
                          #{testResult.minSupportedCode}
                        </dd>
                      </div>
                    )}
                    {testResult.publishedAt && (
                      <div className="flex items-center gap-1.5">
                        <dt className="shrink-0 text-muted-foreground">发布时间：</dt>
                        <dd className="text-foreground">
                          {new Date(testResult.publishedAt).toLocaleString('zh-CN')}
                        </dd>
                      </div>
                    )}
                    {testResult.downloadPath && (
                      <div className="flex items-center gap-1.5 sm:col-span-2">
                        <dt className="shrink-0 text-muted-foreground">下载路径：</dt>
                        <dd className="flex min-w-0 items-center gap-1.5 font-mono text-foreground">
                          <span className="truncate">{testResult.downloadPath}</span>
                          <a
                            href={testResult.downloadPath}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0 text-primary hover:underline"
                            aria-label="打开下载路径"
                          >
                            <ExternalLink className="size-3" />
                          </a>
                        </dd>
                      </div>
                    )}
                    {testResult.sha256 && (
                      <div className="flex items-start gap-1.5 sm:col-span-2">
                        <dt className="shrink-0 text-muted-foreground">SHA-256：</dt>
                        <dd className="min-w-0 flex-1 break-all font-mono text-[10.5px] text-foreground">
                          {testResult.sha256}
                        </dd>
                        <button
                          type="button"
                          onClick={() =>
                            void copyText('sha', testResult.sha256 ?? '', 'SHA-256')
                          }
                          className="shrink-0 text-muted-foreground hover:text-foreground"
                          aria-label="复制 SHA-256"
                        >
                          {copiedKey === 'sha' ? (
                            <Check className="size-3" />
                          ) : (
                            <Copy className="size-3" />
                          )}
                        </button>
                      </div>
                    )}
                    {testResult.changelog && (
                      <div className="sm:col-span-2">
                        <dt className="text-muted-foreground">更新日志：</dt>
                        <dd className="mt-0.5 whitespace-pre-wrap text-foreground">
                          {testResult.changelog}
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
