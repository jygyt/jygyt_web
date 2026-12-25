import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Copy, KeyRound, Loader2, Plus, ShieldOff, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, ToneBadge } from '@/components/ui/primitives';
import { adminApi, type CreatedPublishToken, type PublishTokenInfo } from '@/lib/api';
import { formatRelativeTime } from '@/lib/utils';

function isTokenExpired(token: PublishTokenInfo): boolean {
  if (!token.expiresAt) return false;
  return new Date(token.expiresAt).getTime() <= Date.now();
}

export function PublishTokensSection() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [appId, setAppId] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('90');
  const [createdToken, setCreatedToken] = useState<CreatedPublishToken | null>(null);
  const [copied, setCopied] = useState(false);

  const { data: tokens = [], isLoading } = useQuery({
    queryKey: ['admin-publish-tokens'],
    queryFn: adminApi.listPublishTokens,
  });

  const { data: apps = [] } = useQuery({
    queryKey: ['admin-software'],
    queryFn: adminApi.listSoftware,
  });

  const createMut = useMutation({
    mutationFn: () =>
      adminApi.createPublishToken({
        name: name.trim(),
        appId: appId ? Number(appId) : null,
        expiresInDays: expiresInDays ? Number(expiresInDays) : null,
      }),
    onSuccess: (created) => {
      setCreatedToken(created);
      setCopied(false);
      setName('');
      setAppId('');
      toast.success('发布令牌已创建，请立即复制保存明文');
      void queryClient.invalidateQueries({ queryKey: ['admin-publish-tokens'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const revokeMut = useMutation({
    mutationFn: adminApi.revokePublishToken,
    onSuccess: () => {
      toast.success('发布令牌已吊销');
      void queryClient.invalidateQueries({ queryKey: ['admin-publish-tokens'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleCopyToken = async () => {
    if (!createdToken) return;
    try {
      await navigator.clipboard.writeText(createdToken.token);
      setCopied(true);
      toast.success('已复制完整发布令牌');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('请复制保存发布令牌（关闭后无法再次查看）', createdToken.token);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('请输入令牌名称');
      return;
    }
    createMut.mutate();
  };

  const handleRevoke = (token: PublishTokenInfo) => {
    if (
      !window.confirm(
        `确认吊销发布令牌「${token.name}」（${token.tokenPrefix}...）吗？吊销后使用该令牌的 CI / 脚本将立即无法发版。`,
      )
    ) {
      return;
    }
    revokeMut.mutate(token.id);
  };

  return (
    <div className="space-y-4 border-t border-border pt-5">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="size-4" />
          CI / 脚本发布令牌（Publish Tokens）
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          用于 GitHub Actions 或本地脚本调用{' '}
          <code className="font-mono text-[11px]">POST /api/publish/software/&#123;slug&#125;/releases</code>{' '}
          自动推送安装包。服务端仅保存 SHA-256 哈希，明文只在创建时展示一次。
        </p>
      </div>

      {/* Create form */}
      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-muted/20 p-4 sm:grid-cols-[minmax(0,1fr)_180px_130px_auto] sm:items-end"
      >
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground">令牌名称 *</label>
          <Input
            maxLength={64}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：GitHub Actions Android 发版"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground">作用域</label>
          <select
            aria-label="令牌作用域"
            value={appId}
            onChange={(e) => setAppId(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-xs"
          >
            <option value="">全部软件</option>
            {apps.map((a) => (
              <option key={a.id} value={String(a.id)}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground">有效期</label>
          <select
            aria-label="令牌有效期"
            value={expiresInDays}
            onChange={(e) => setExpiresInDays(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-xs"
          >
            <option value="">永不过期</option>
            <option value="30">30 天</option>
            <option value="90">90 天</option>
            <option value="365">365 天</option>
          </select>
        </div>
        <Button type="submit" size="sm" disabled={createMut.isPending} className="h-9">
          {createMut.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Plus className="size-3.5" />
          )}
          创建令牌
        </Button>
      </form>

      {/* One-time plaintext token warning banner */}
      {createdToken && (
        <div className="space-y-2.5 rounded-lg border border-amber-500/50 bg-amber-50 p-4 dark:bg-amber-950/40">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                  令牌「{createdToken.name}」已创建 — 仅展示这一次
                </p>
                <p className="mt-0.5 text-[11px] text-amber-800/90 dark:text-amber-300/90">
                  请立即复制到 CI Secrets 或安全凭证管理器中；关闭此提示后将无法再次查看完整令牌。
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCreatedToken(null)}
              aria-label="关闭令牌提示"
              className="rounded p-1 text-amber-700 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-900/60"
            >
              <X className="size-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 select-all break-all rounded-md border border-amber-500/30 bg-background px-3 py-2 font-mono text-xs text-foreground">
              {createdToken.token}
            </code>
            <Button type="button" size="sm" onClick={() => void handleCopyToken()}>
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {copied ? '已复制' : '复制令牌'}
            </Button>
          </div>

          <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
            调用时请设置请求头：
            <code className="ml-1 font-mono">Authorization: Bearer &lt;token&gt;</code>
          </p>
        </div>
      )}

      {/* Existing tokens list */}
      {isLoading ? (
        <p className="py-4 text-center text-xs text-muted-foreground">正在加载发布令牌...</p>
      ) : tokens.length === 0 ? (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState
            icon={<KeyRound className="size-5" />}
            title="还没有创建发布令牌"
            description="创建一个绑定到指定软件的令牌，即可在 CI 或本地脚本中安全上传新版本。"
          />
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {tokens.map((token) => {
            const expired = isTokenExpired(token);
            const inactive = token.isRevoked || expired;
            return (
              <li
                key={token.id}
                className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
                  inactive ? 'opacity-65' : ''
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-foreground">{token.name}</span>
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {token.tokenPrefix}...
                    </code>
                    <ToneBadge tone="info">{token.appName ?? '全部软件'}</ToneBadge>
                    {token.isRevoked ? (
                      <ToneBadge tone="neutral">已吊销</ToneBadge>
                    ) : expired ? (
                      <ToneBadge tone="warning">已过期</ToneBadge>
                    ) : (
                      <ToneBadge tone="success">有效</ToneBadge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    最近使用：{formatRelativeTime(token.lastUsedAt)} · 到期时间：
                    {token.expiresAt
                      ? new Date(token.expiresAt).toLocaleDateString('zh-CN')
                      : '永不过期'}{' '}
                    · 创建于 {new Date(token.createdAt).toLocaleDateString('zh-CN')}
                  </p>
                </div>

                {!token.isRevoked && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={revokeMut.isPending}
                    className="text-destructive hover:text-destructive"
                    onClick={() => handleRevoke(token)}
                  >
                    <ShieldOff className="size-3.5" />
                    吊销
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
