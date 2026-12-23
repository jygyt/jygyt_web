import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  CircleDashed,
  Download,
  Package,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/controls';
import { EmptyState, Skeleton, ToneBadge } from '@/components/ui/primitives';
import { SoftwareAppSheet } from '@/features/software/SoftwareAppSheet';
import { SoftwareReleasesSheet } from '@/features/software/SoftwareReleasesSheet';
import { adminApi, type SoftwareApp } from '@/lib/api';
import { resolveLucideIcon } from '@/lib/icons';

type FilterTab = 'all' | 'visible' | 'hidden';

export function SoftwarePage() {
  const queryClient = useQueryClient();
  const { data: apps = [], isLoading } = useQuery({
    queryKey: ['admin-software'],
    queryFn: adminApi.listSoftware,
  });

  const [tab, setTab] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  const [appSheetOpen, setAppSheetOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<SoftwareApp | null>(null);
  const [releaseAppId, setReleaseAppId] = useState<number | null>(null);

  const releaseApp = useMemo(
    () => apps.find((a) => a.id === releaseAppId) ?? null,
    [apps, releaseAppId],
  );

  const counts = useMemo(
    () => ({
      all: apps.length,
      visible: apps.filter((a) => a.isVisible).length,
      hidden: apps.filter((a) => !a.isVisible).length,
    }),
    [apps],
  );

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return apps.filter((a) => {
      if (tab === 'visible' && !a.isVisible) return false;
      if (tab === 'hidden' && a.isVisible) return false;
      if (
        kw &&
        !a.name.toLowerCase().includes(kw) &&
        !a.summary.toLowerCase().includes(kw) &&
        !a.slug.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [apps, tab, search]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-software'] });
  };

  const deleteMut = useMutation({
    mutationFn: adminApi.deleteSoftwareApp,
    onSuccess: () => {
      toast.success('软件及关联安装包已删除');
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight leading-tight">软件发布管理</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            发布你开发的桌面/移动端软件，上传安装包自动计算 SHA-256 与体积，并实时统计前台下载次数。
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => {
            setEditingApp(null);
            setAppSheetOpen(true);
          }}
        >
          <Plus className="size-3.5" />
          新建软件
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
        <div className="inline-flex items-center rounded-md border border-border bg-background p-0.5">
          {(
            [
              ['all', '全部', counts.all],
              ['visible', '已公开', counts.visible],
              ['hidden', '草稿', counts.hidden],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded px-2.5 py-1 text-xs transition-colors ${
                tab === key
                  ? 'bg-muted font-medium text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {label}
              <span className="ml-1 text-[10px] tabular-nums opacity-80">{count}</span>
            </button>
          ))}
        </div>

        <div className="flex-1" />

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索软件名称或标识..."
            className="h-8 w-52 rounded-md border border-input bg-background pl-8 pr-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-2.5 rounded-lg border border-border bg-card p-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState
            icon={<Package className="size-5" />}
            title={apps.length === 0 ? '还没有发布任何软件' : '没有符合筛选条件的软件'}
            description={
              apps.length === 0
                ? '点击右上角“新建软件”，创建后即可上传 Windows/macOS/Linux/Android 安装包供访客直接下载。'
                : '可以清空搜索词或重置状态筛选。'
            }
            action={
              apps.length === 0 ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingApp(null);
                    setAppSheetOpen(true);
                  }}
                >
                  <Plus className="size-3.5" />
                  创建第一个软件
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setTab('all');
                    setSearch('');
                  }}
                >
                  重置筛选
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 border-b border-border bg-muted/40 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-semibold">软件名称</th>
                <th className="px-4 py-2.5 font-semibold">最新版本</th>
                <th className="px-4 py-2.5 font-semibold">状态</th>
                <th className="px-4 py-2.5 text-right font-semibold">安装包数</th>
                <th className="px-4 py-2.5 text-right font-semibold">累计下载</th>
                <th className="px-4 py-2.5 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((app) => {
                const latest = app.releases.find((r) => r.isLatest) ?? app.releases[0];
                const LucideIcon = resolveLucideIcon(app.iconValue);
                return (
                  <tr
                    key={app.id}
                    className={`group transition-colors hover:bg-muted/40 ${
                      app.isVisible ? '' : 'opacity-60'
                    }`}
                  >
                    <td className="max-w-[340px] px-4 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg text-xs font-semibold text-white"
                          style={{
                            backgroundColor:
                              app.iconType === 'image' ? 'transparent' : app.iconBg || '#059669',
                          }}
                        >
                          {app.iconType === 'image' && app.iconValue ? (
                            <img src={app.iconValue} alt="" className="size-7 rounded object-contain" />
                          ) : app.iconType === 'lucide' ? (
                            <LucideIcon className="size-4" />
                          ) : (
                            (app.iconValue || app.name).slice(0, 2)
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-medium">{app.name}</span>
                            {app.isFeatured && (
                              <ToneBadge tone="info">
                                <Sparkles className="size-2.5" />
                                推荐
                              </ToneBadge>
                            )}
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {app.summary || app.slug}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-2.5">
                      {latest ? (
                        <ToneBadge tone="success">
                          <Download className="size-2.5" />
                          {latest.version}
                        </ToneBadge>
                      ) : (
                        <ToneBadge tone="warning">未上传包</ToneBadge>
                      )}
                    </td>

                    <td className="px-4 py-2.5">
                      {app.isVisible ? (
                        <ToneBadge tone="success">
                          <CheckCircle2 className="size-3" />
                          公开
                        </ToneBadge>
                      ) : (
                        <ToneBadge tone="neutral">
                          <CircleDashed className="size-3" />
                          草稿
                        </ToneBadge>
                      )}
                    </td>

                    <td className="px-4 py-2.5 text-right font-mono text-xs text-muted-foreground tabular-nums">
                      {app.releases.length}
                    </td>

                    <td className="px-4 py-2.5 text-right font-mono text-xs font-medium tabular-nums">
                      {app.totalDownloads}
                    </td>

                    <td className="px-4 py-2.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setReleaseAppId(app.id)}
                        >
                          <Upload className="size-3" />
                          安装包
                        </Button>
                        <Tooltip content="编辑软件信息" side="left">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`编辑 ${app.name}`}
                            onClick={() => {
                              setEditingApp(app);
                              setAppSheetOpen(true);
                            }}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                        </Tooltip>
                        <Tooltip content="删除软件" side="left">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`删除 ${app.name}`}
                            className="text-destructive hover:text-destructive"
                            onClick={() => {
                              if (
                                window.confirm(
                                  `确认删除软件「${app.name}」及其全部 ${app.releases.length} 个安装包吗？`,
                                )
                              ) {
                                deleteMut.mutate(app.id);
                              }
                            }}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </Tooltip>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <SoftwareAppSheet
        open={appSheetOpen}
        app={editingApp}
        onOpenChange={setAppSheetOpen}
        onSaved={invalidate}
      />

      <SoftwareReleasesSheet
        open={releaseAppId !== null}
        app={releaseApp}
        onOpenChange={(open) => {
          if (!open) setReleaseAppId(null);
        }}
        onChanged={invalidate}
      />
    </div>
  );
}
