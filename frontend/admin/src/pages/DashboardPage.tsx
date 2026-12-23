import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  FolderKanban,
  Globe,
  History,
  Plus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EmptyState, Skeleton, ToneBadge } from '@/components/ui/primitives';
import { adminApi } from '@/lib/api';
import { formatRelativeTime } from '@/lib/utils';

export function DashboardPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: adminApi.getDashboardStats,
  });

  const healthMut = useMutation({
    mutationFn: adminApi.runHealthCheck,
    onSuccess: (count) => {
      toast.success(`已完成 ${count} 个开启探活项目的状态检测`);
      void queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-sites'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleExport = async () => {
    try {
      const payload = await adminApi.exportBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nav-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('已导出导航配置 JSON 备份');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '导出失败');
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-8 w-28" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-lg border border-border bg-card p-5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-3 h-8 w-16" />
              <Skeleton className="mt-2 h-3 w-28" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-center">
        <p className="text-sm font-medium">无法加载仪表盘统计数据</p>
        <Button size="sm" variant="outline" className="mt-3" onClick={() => void refetch()}>
          <RefreshCw className="size-3.5" />
          重新加载
        </Button>
      </div>
    );
  }

  const monitoredTotal = data.healthUp + data.healthDown;
  const healthyRate =
    monitoredTotal > 0 ? Math.round((data.healthUp / monitoredTotal) * 100) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight leading-tight">概览仪表盘</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            管理对外展示的个人作品、常用资源、素材缓存与配置快照。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void handleExport()}>
            <Download className="size-3.5" />
            导出导航配置
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={healthMut.isPending}
            onClick={() => healthMut.mutate()}
          >
            <Activity className="size-3.5" />
            {healthMut.isPending ? '探活中...' : '立即探活'}
          </Button>
          <Button size="sm" asChild>
            <Link to="/sites">
              <Plus className="size-3.5" />
              管理作品
            </Link>
          </Button>
        </div>
      </div>

      {/* 4 张克制型 KPI 卡片（大数字 tabular-nums + 弱化标签 + 语义信号） */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-lg border border-border bg-card p-5">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              收录作品总数
            </p>
            <Globe className="size-4 text-muted-foreground" />
          </div>
          <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">
            {data.totalSites}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            已公开 {data.visibleSites} · 隐藏草稿 {data.totalSites - data.visibleSites}
          </p>
        </article>

        <article className="rounded-lg border border-border bg-card p-5">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              重点推荐作品
            </p>
            <Sparkles className="size-4 text-muted-foreground" />
          </div>
          <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">
            {data.featuredSites}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">支持 2×1 / 2×2 大卡片展示</p>
        </article>

        <article className="rounded-lg border border-border bg-card p-5">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              导航分类数
            </p>
            <FolderKanban className="size-4 text-muted-foreground" />
          </div>
          <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">
            {data.totalGroups}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">支持左侧栏自动隐藏与排序</p>
        </article>

        <article className="rounded-lg border border-border bg-card p-5">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              在线探活状态
            </p>
            {data.healthDown > 0 ? (
              <ToneBadge tone="error">
                <AlertTriangle className="size-3" />
                {data.healthDown} 异常
              </ToneBadge>
            ) : (
              <ToneBadge tone="success">
                <CheckCircle2 className="size-3" />
                健康
              </ToneBadge>
            )}
          </div>
          <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">
            {healthyRate !== null ? (
              <>
                {healthyRate}
                <span className="ml-0.5 text-base font-normal text-muted-foreground">%</span>
              </>
            ) : (
              '—'
            )}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            在线 {data.healthUp} · 异常 {data.healthDown} · 未探测 {data.healthUnknown}
          </p>
        </article>
      </div>

      {/* 下半区：左侧异常告警 + 右侧最近变更时间轴 */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h2 className="text-sm font-semibold">探活异常告警</h2>
            <span className="text-xs text-muted-foreground">仅监控已开启探活的公开站点</span>
          </div>

          {data.unhealthySites.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="size-5" />}
              title="所有已监测服务均状态正常"
              description="当前没有探活失败的站点。你可以在作品编辑抽屉中为重要自建服务开启定时探活。"
            />
          ) : (
            <ul className="divide-y divide-border">
              {data.unhealthySites.map((site) => (
                <li
                  key={site.id}
                  className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/40"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{site.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{site.url}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatRelativeTime(site.lastCheckedAt)}
                    </span>
                    <ToneBadge tone="error">
                      <AlertTriangle className="size-3" />
                      离线
                    </ToneBadge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h2 className="text-sm font-semibold">最近变更时间轴</h2>
            <Link
              to="/snapshots"
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              查看全部
            </Link>
          </div>

          {data.recentSnapshots.length === 0 ? (
            <EmptyState
              icon={<History className="size-5" />}
              title="暂无变更记录"
              description="编辑分类、作品或站点配置后将自动记录快照，支持一键回滚。"
            />
          ) : (
            <ol className="relative ml-6 space-y-5 border-l border-border py-5 pr-5">
              {data.recentSnapshots.map((snap) => (
                <li key={snap.id} className="relative pl-5">
                  <span className="absolute -left-[5px] top-1.5 size-2.5 rounded-full bg-primary ring-4 ring-card" />
                  <p className="text-sm font-medium leading-snug">{snap.summary}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {snap.groupCount} 分类 · {snap.siteCount} 作品 · {formatRelativeTime(snap.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
