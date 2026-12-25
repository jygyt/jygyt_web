import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileArchive, Image, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/controls';
import { EmptyState, Skeleton, ToneBadge } from '@/components/ui/primitives';
import { adminApi } from '@/lib/api';
import { formatBytes, formatRelativeTime } from '@/lib/utils';

type MediaCategoryFilter = 'all' | 'icons' | 'wallpapers' | 'screenshots' | 'releases' | 'unused';

export function MediaPage() {
  const queryClient = useQueryClient();
  const iconInputRef = useRef<HTMLInputElement>(null);
  const wpInputRef = useRef<HTMLInputElement>(null);

  const [categoryTab, setCategoryTab] = useState<MediaCategoryFilter>('all');
  const [search, setSearch] = useState('');

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['admin-media'],
    queryFn: adminApi.listMedia,
  });

  const uploadMut = useMutation({
    mutationFn: ({ type, file }: { type: 'icon' | 'wallpaper'; file: File }) =>
      adminApi.uploadFile(type, file),
    onSuccess: () => {
      toast.success('素材上传成功');
      void queryClient.invalidateQueries({ queryKey: ['admin-media'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: adminApi.deleteMedia,
    onSuccess: () => {
      toast.success('已删除素材文件');
      void queryClient.invalidateQueries({ queryKey: ['admin-media'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const cleanupMut = useMutation({
    mutationFn: adminApi.cleanupMedia,
    onSuccess: (count) => {
      toast.success(count > 0 ? `已清理 ${count} 个未引用素材` : '当前没有需要清理的孤儿素材');
      void queryClient.invalidateQueries({ queryKey: ['admin-media'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const setWallpaperMut = useMutation({
    mutationFn: async (path: string) => {
      const current = await adminApi.getSettings();
      const prevTheme = (current.default_theme ?? {}) as Record<string, unknown>;
      return adminApi.updateSettings({
        default_theme: { ...prevTheme, wallpaperUrl: path },
      });
    },
    onSuccess: () => {
      toast.success('已设为前台默认壁纸');
      void queryClient.invalidateQueries({ queryKey: ['admin-media'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-snapshots'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const orphanCount = items.filter((i) => !i.inUse).length;
  const cleanupCount = items.filter((i) => i.canBatchCleanup).length;

  const counts = useMemo(
    () => ({
      all: items.length,
      icons: items.filter((i) => i.category === 'icons').length,
      wallpapers: items.filter((i) => i.category === 'wallpapers').length,
      screenshots: items.filter((i) => i.category === 'screenshots').length,
      releases: items.filter((i) => i.category === 'releases').length,
      unused: orphanCount,
    }),
    [items, orphanCount],
  );

  const filteredItems = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryTab === 'unused' && item.inUse) return false;
      if (categoryTab !== 'all' && categoryTab !== 'unused' && item.category !== categoryTab) {
        return false;
      }
      if (kw && !item.filename.toLowerCase().includes(kw) && !item.path.toLowerCase().includes(kw)) {
        return false;
      }
      return true;
    });
  }, [items, categoryTab, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight leading-tight">素材库</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            共 {items.length} 个文件，占用 {formatBytes(items.reduce((n, i) => n + i.sizeBytes, 0))}，
            其中安装包{' '}
            {formatBytes(
              items
                .filter((i) => i.category === 'releases')
                .reduce((n, i) => n + i.sizeBytes, 0),
            )}
            ；未引用 {orphanCount} 个（超过 24 小时可批量清理 {cleanupCount} 个）。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={iconInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) uploadMut.mutate({ type: 'icon', file });
              e.target.value = '';
            }}
          />
          <input
            ref={wpInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) uploadMut.mutate({ type: 'wallpaper', file });
              e.target.value = '';
            }}
          />

          <Button
            variant="outline"
            size="sm"
            disabled={cleanupCount === 0 || cleanupMut.isPending}
            onClick={() => {
              if (
                window.confirm(
                  `确认批量清理 ${cleanupCount} 个超过 24 小时未被站点、软件或历史快照引用的素材吗？`,
                )
              ) {
                cleanupMut.mutate();
              }
            }}
          >
            <Trash2 className="size-3.5" />
            清理未引用 ({cleanupCount})
          </Button>
          <Button variant="outline" size="sm" onClick={() => iconInputRef.current?.click()}>
            <Upload className="size-3.5" />
            上传图标
          </Button>
          <Button size="sm" onClick={() => wpInputRef.current?.click()}>
            <Upload className="size-3.5" />
            上传壁纸
          </Button>
        </div>
      </div>

      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
          <div className="inline-flex flex-wrap items-center rounded-md border border-border bg-background p-0.5">
            {(
              [
                ['all', '全部', counts.all],
                ['icons', '图标', counts.icons],
                ['wallpapers', '壁纸', counts.wallpapers],
                ['screenshots', '软件截图', counts.screenshots],
                ['releases', '安装包', counts.releases],
                ['unused', '未引用', counts.unused],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCategoryTab(key)}
                className={`rounded px-2.5 py-1 text-xs transition-colors ${
                  categoryTab === key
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
              placeholder="搜索文件名..."
              className="h-8 w-48 rounded-md border border-input bg-background pl-8 pr-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44 rounded-lg" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState
            icon={<Image className="size-5" />}
            title="素材库为空"
            description="手动上传壁纸/图标，或在编辑作品时使用“一键抓取 Favicon”后，缓存文件会显示在这里。"
            action={
              <Button size="sm" onClick={() => wpInputRef.current?.click()}>
                <Upload className="size-3.5" />
                上传第一张壁纸
              </Button>
            }
          />
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState
            icon={<Image className="size-5" />}
            title="没有符合筛选条件的素材"
            description="尝试切换素材分类或清空文件名搜索词。"
            action={
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setCategoryTab('all');
                  setSearch('');
                }}
              >
                重置筛选
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {filteredItems.map((item) => {
            const releaseProtected = item.category === 'releases' && !item.canBatchCleanup;
            return (
              <article
                key={item.path}
                className="group overflow-hidden rounded-lg border border-border bg-card transition-shadow hover:shadow-md"
              >
                <div className="relative flex h-32 items-center justify-center bg-muted/50 p-3">
                  {item.category === 'releases' ? (
                    <div className="flex flex-col items-center gap-1.5 text-muted-foreground">
                      <FileArchive className="size-7" />
                      <span className="text-xs">软件安装包</span>
                    </div>
                  ) : (
                    <img
                      src={item.path}
                      alt={item.filename}
                      loading="lazy"
                      className={
                        item.category === 'wallpapers' || item.category === 'screenshots'
                          ? 'h-full w-full rounded object-cover'
                          : 'size-14 rounded-xl object-contain'
                      }
                    />
                  )}
                  <div className="absolute left-2 top-2">
                    {item.inUse ? (
                      <ToneBadge tone="success">
                        <CheckCircle2 className="size-3" />
                        使用中
                      </ToneBadge>
                    ) : (
                      <ToneBadge tone="neutral">未引用</ToneBadge>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium" title={item.path}>
                      {item.filename}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                      {formatBytes(item.sizeBytes)} · {formatRelativeTime(item.modifiedAt)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {item.category === 'wallpapers' && (
                      <Tooltip content="设为前台默认壁纸">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="设为前台默认壁纸"
                          onClick={() => setWallpaperMut.mutate(item.path)}
                        >
                          <Sparkles className="size-3.5" />
                        </Button>
                      </Tooltip>
                    )}
                    {!item.inUse && (
                      <Tooltip
                        content={
                          releaseProtected
                            ? '上传未满 24 小时的未引用安装包暂不可删除'
                            : '删除文件'
                        }
                      >
                        <span>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="删除素材"
                            disabled={releaseProtected || delMut.isPending}
                            className="text-destructive hover:text-destructive"
                            onClick={() => {
                              if (window.confirm(`确认删除未引用文件「${item.filename}」吗？`)) {
                                delMut.mutate(item.path);
                              }
                            }}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </span>
                      </Tooltip>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
