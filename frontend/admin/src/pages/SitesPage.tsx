import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  CircleDashed,
  ExternalLink,
  Eye,
  EyeOff,
  FolderInput,
  Globe,
  GripHorizontal,
  LayoutGrid,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
} from '@/components/ui/controls';
import { EmptyState, Skeleton, ToneBadge } from '@/components/ui/primitives';
import { SiteSheet } from '@/features/sites/SiteSheet';
import { adminApi, type NavSite } from '@/lib/api';
import { resolveLucideIcon } from '@/lib/icons';
import { sitesRoute } from '@/router';

type StatusTab = 'all' | 'visible' | 'hidden' | 'featured';

function SortableSiteTile({ site }: { site: NavSite }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: site.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      className={`flex cursor-grab items-center gap-3 rounded-lg border border-border bg-card p-3 transition-shadow hover:shadow-md ${
        site.isVisible ? '' : 'opacity-60'
      }`}
    >
      <GripHorizontal className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{site.title}</p>
        <p className="truncate text-xs text-muted-foreground">
          {site.cardSize} · #{site.sortOrder}
        </p>
      </div>
    </div>
  );
}

export function SitesPage() {
  const queryClient = useQueryClient();
  const routeSearch = sitesRoute.useSearch();

  const { data: groups = [] } = useQuery({
    queryKey: ['admin-groups'],
    queryFn: adminApi.listGroups,
  });

  const { data: sites = [], isLoading } = useQuery({
    queryKey: ['admin-sites'],
    queryFn: () => adminApi.listSites(),
  });

  const [statusTab, setStatusTab] = useState<StatusTab>('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [search, setSearch] = useState(() => routeSearch.q ?? '');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [moveTargetGroupId, setMoveTargetGroupId] = useState<string>('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingSite, setEditingSite] = useState<NavSite | null>(null);
  const [gridOrdered, setGridOrdered] = useState<NavSite[]>([]);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);

  // Sync incoming search query from CommandPalette / Dashboard links
  useEffect(() => {
    if (routeSearch.q !== undefined) {
      setSearch(routeSearch.q);
    }
  }, [routeSearch.q]);

  // Clear checked rows whenever filter criteria change so batch actions never target hidden items
  useEffect(() => {
    setRowSelection({});
  }, [statusTab, groupFilter, search]);

  // Ensure moveTargetGroupId always points to an existing group
  useEffect(() => {
    if (groups.length === 0) {
      if (moveTargetGroupId !== '') setMoveTargetGroupId('');
      return;
    }
    const exists = groups.some((g) => String(g.id) === moveTargetGroupId);
    if (!exists) {
      setMoveTargetGroupId(String(groups[0].id));
    }
  }, [groups, moveTargetGroupId]);

  const counts = useMemo(
    () => ({
      all: sites.length,
      visible: sites.filter((s) => s.isVisible).length,
      hidden: sites.filter((s) => !s.isVisible).length,
      featured: sites.filter((s) => s.isFeatured).length,
    }),
    [sites],
  );

  const filteredSites = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return sites.filter((s) => {
      if (statusTab === 'visible' && !s.isVisible) return false;
      if (statusTab === 'hidden' && s.isVisible) return false;
      if (statusTab === 'featured' && !s.isFeatured) return false;
      if (groupFilter !== 'all' && String(s.groupId) !== groupFilter) return false;
      if (
        kw &&
        !s.title.toLowerCase().includes(kw) &&
        !s.url.toLowerCase().includes(kw) &&
        !(s.intranetUrl && s.intranetUrl.toLowerCase().includes(kw)) &&
        !s.description.toLowerCase().includes(kw) &&
        !(Array.isArray(s.tags) && s.tags.some((t) => t.toLowerCase().includes(kw)))
      ) {
        return false;
      }
      return true;
    });
  }, [sites, statusTab, groupFilter, search]);

  const canDragGrid = groupFilter !== 'all' && statusTab === 'all' && search.trim() === '';

  useEffect(() => {
    setGridOrdered(filteredSites);
  }, [filteredSites]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-sites'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-groups'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-snapshots'] });
  };

  const deleteMut = useMutation({
    mutationFn: adminApi.deleteSite,
    onSuccess: () => {
      toast.success('站点已删除');
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const batchMut = useMutation({
    mutationFn: adminApi.batchSites,
    onSuccess: (count) => {
      toast.success(`已批量处理 ${count} 个站点`);
      setRowSelection({});
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const reorderMut = useMutation({
    mutationFn: adminApi.reorderSites,
    onSuccess: () => {
      toast.success('作品拖拽排序已保存');
      invalidateAll();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      setGridOrdered(filteredSites);
    },
  });

  const columns = useMemo<ColumnDef<NavSite>[]>(
    () => [
      {
        id: 'select',
        enableSorting: false,
        header: ({ table }) => (
          <input
            type="checkbox"
            aria-label="全选"
            className="size-3.5 accent-primary"
            checked={table.getIsAllRowsSelected()}
            onChange={table.getToggleAllRowsSelectedHandler()}
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            aria-label={`选择 ${row.original.title}`}
            className="size-3.5 accent-primary"
            checked={row.getIsSelected()}
            onChange={row.getToggleSelectedHandler()}
          />
        ),
      },
      {
        accessorKey: 'title',
        header: '作品 / 链接',
        cell: ({ row }) => {
          const s = row.original;
          const LucideIcon = resolveLucideIcon(s.iconValue);
          return (
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg text-xs font-semibold text-white"
                style={{
                  backgroundColor: s.iconType === 'image' ? 'transparent' : s.iconBg || '#3f3f46',
                }}
              >
                {s.iconType === 'image' && s.iconValue ? (
                  <img src={s.iconValue} alt="" className="size-7 rounded object-contain" />
                ) : s.iconType === 'lucide' ? (
                  <LucideIcon className="size-4" />
                ) : (
                  (s.iconValue || s.title).slice(0, 2)
                )}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-medium">{s.title}</span>
                  {s.isFeatured && (
                    <ToneBadge tone="info">
                      <Sparkles className="size-2.5" />
                      推荐
                    </ToneBadge>
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground" title={s.url}>
                  {s.description || s.url}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'groupId',
        header: '分类',
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">
            {groupMap.get(row.original.groupId) ?? `#${row.original.groupId}`}
          </span>
        ),
      },
      {
        accessorKey: 'cardSize',
        header: '规格',
        cell: ({ row }) => <ToneBadge tone="neutral">{row.original.cardSize}</ToneBadge>,
      },
      {
        accessorKey: 'isVisible',
        header: '状态',
        cell: ({ row }) => {
          const s = row.original;
          if (!s.isVisible) {
            return (
              <ToneBadge tone="neutral">
                <CircleDashed className="size-3" />
                草稿
              </ToneBadge>
            );
          }
          if (s.enableHealthCheck && s.healthStatus === 'down') {
            return (
              <ToneBadge tone="error">
                <AlertTriangle className="size-3" />
                探活异常
              </ToneBadge>
            );
          }
          return (
            <ToneBadge tone="success">
              <CheckCircle2 className="size-3" />
              已公开
            </ToneBadge>
          );
        },
      },
      {
        accessorKey: 'latencyMs',
        header: () => <span className="block text-right">延迟</span>,
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs text-muted-foreground tabular-nums">
            {row.original.latencyMs != null ? (
              <>
                {row.original.latencyMs}
                <span className="ml-0.5 text-[10px]">ms</span>
              </>
            ) : (
              '—'
            )}
          </div>
        ),
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="block text-right">操作</span>,
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="flex items-center justify-end gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:focus-within:opacity-100 sm:group-hover:opacity-100">
              <Tooltip content="编辑" side="left">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`编辑 ${s.title}`}
                  onClick={() => {
                    setEditingSite(s);
                    setSheetOpen(true);
                  }}
                >
                  <Pencil className="size-3.5" />
                </Button>
              </Tooltip>

              <Tooltip content="新标签打开" side="left">
                <Button variant="ghost" size="icon" aria-label={`打开 ${s.title}`} asChild>
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-3.5" />
                  </a>
                </Button>
              </Tooltip>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="更多操作">
                    <MoreHorizontal className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={() =>
                      batchMut.mutate({ ids: [s.id], action: s.isVisible ? 'hide' : 'show' })
                    }
                  >
                    {s.isVisible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    {s.isVisible ? '设为草稿隐藏' : '公开展示'}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={() => {
                      if (window.confirm(`确认删除「${s.title}」吗？删除前将自动留存回滚快照。`)) {
                        deleteMut.mutate(s.id);
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" />
                    删除站点
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [groupMap, batchMut, deleteMut],
  );

  const table = useReactTable({
    data: filteredSites,
    columns,
    state: { sorting, rowSelection },
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    getRowId: (row) => String(row.id),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const selectedIds = Object.keys(rowSelection)
    .filter((k) => rowSelection[k])
    .map(Number);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const handleGridDragEnd = (event: DragEndEvent) => {
    if (!canDragGrid) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = gridOrdered.findIndex((s) => s.id === active.id);
    const newIdx = gridOrdered.findIndex((s) => s.id === over.id);
    if (oldIdx === -1 || newIdx === -1) return;
    const moved = arrayMove(gridOrdered, oldIdx, newIdx);
    setGridOrdered(moved);
    reorderMut.mutate(
      moved.map((item, idx) => ({
        id: item.id,
        groupId: item.groupId,
        sortOrder: idx,
      })),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight leading-tight">作品与资源管理</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            维护前台展示的全部项目卡片，支持批量操作、一键抓图与按分类可视化拖拽排序。
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => {
            setEditingSite(null);
            setSheetOpen(true);
          }}
        >
          <Plus className="size-3.5" />
          新增作品
        </Button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
        <div className="inline-flex items-center rounded-md border border-border bg-background p-0.5">
          {(
            [
              ['all', '全部', counts.all],
              ['visible', '已公开', counts.visible],
              ['hidden', '草稿', counts.hidden],
              ['featured', '推荐', counts.featured],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusTab(key)}
              className={`rounded px-2.5 py-1 text-xs transition-colors ${
                statusTab === key
                  ? 'bg-muted font-medium text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {label}
              <span className="ml-1 text-[10px] tabular-nums opacity-80">{count}</span>
            </button>
          ))}
        </div>

        <select
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          aria-label="按分类筛选"
          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="all">全部分类</option>
          {groups.map((g) => (
            <option key={g.id} value={String(g.id)}>
              {g.name}
            </option>
          ))}
        </select>

        <div className="inline-flex items-center rounded-md border border-border bg-background p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${
              viewMode === 'table'
                ? 'bg-muted font-medium text-foreground'
                : 'text-muted-foreground'
            }`}
          >
            <Table2 className="size-3.5" />
            表格
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('grid');
              if (groupFilter === 'all' && groups.length > 0) {
                setGroupFilter(String(groups[0].id));
                setStatusTab('all');
                setSearch('');
              }
            }}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${
              viewMode === 'grid'
                ? 'bg-muted font-medium text-foreground'
                : 'text-muted-foreground'
            }`}
          >
            <LayoutGrid className="size-3.5" />
            拖拽排序
          </button>
        </div>

        <div className="flex-1" />

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索标题、链接或标签..."
            className="h-8 w-52 rounded-md border border-input bg-background pl-8 pr-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      </div>

      {/* 批量操作条 */}
      {selectedIds.length > 0 && viewMode === 'table' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2 text-xs">
          <span className="font-medium tabular-nums">已选择 {selectedIds.length} 项</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {groups.length > 0 && (
              <div className="flex items-center gap-1">
                <select
                  aria-label="选择目标分类"
                  value={moveTargetGroupId}
                  onChange={(e) => setMoveTargetGroupId(e.target.value)}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={String(g.id)}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!moveTargetGroupId || batchMut.isPending}
                  onClick={() =>
                    batchMut.mutate({
                      ids: selectedIds,
                      action: 'move',
                      targetGroupId: Number(moveTargetGroupId),
                    })
                  }
                >
                  <FolderInput className="size-3.5" />
                  移动分类
                </Button>
              </div>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => batchMut.mutate({ ids: selectedIds, action: 'show' })}
            >
              批量公开
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => batchMut.mutate({ ids: selectedIds, action: 'hide' })}
            >
              批量隐藏
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                if (window.confirm(`确认批量删除这 ${selectedIds.length} 个站点吗？`)) {
                  batchMut.mutate({ ids: selectedIds, action: 'delete' });
                }
              }}
            >
              批量删除
            </Button>
          </div>
        </div>
      )}

      {/* 主体：Skeleton / Empty / Table / Drag Grid */}
      {isLoading ? (
        <div className="space-y-2.5 rounded-lg border border-border bg-card p-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : viewMode === 'grid' && !canDragGrid ? (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState
            icon={<LayoutGrid className="size-5" />}
            title="请先选定单个分类后再拖拽排序"
            description="为防止跨分类或筛选子集覆盖排序号，拖拽排序仅针对单个完整分类开放。"
            action={
              groups.length > 0 ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setGroupFilter(String(groups[0].id));
                    setStatusTab('all');
                    setSearch('');
                  }}
                >
                  切换到「{groups[0].name}」开始排序
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : filteredSites.length === 0 ? (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState
            icon={<Globe className="size-5" />}
            title={sites.length === 0 ? '还没有收录任何作品' : '没有符合当前筛选条件的作品'}
            description={
              sites.length === 0
                ? '点击右上角按钮添加第一个个人项目或精选资源，支持输入 URL 一键抓取图标。'
                : '可以清空搜索词或重置上方状态/分类筛选。'
            }
            action={
              sites.length === 0 ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingSite(null);
                    setSheetOpen(true);
                  }}
                >
                  <Plus className="size-3.5" />
                  新增第一个作品
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setStatusTab('all');
                    setGroupFilter('all');
                    setSearch('');
                  }}
                >
                  重置筛选条件
                </Button>
              )
            }
          />
        </div>
      ) : viewMode === 'grid' ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            正在对分类「{groupMap.get(Number(groupFilter)) ?? groupFilter}」排序：按住卡片拖拽调整顺序，松手后自动保存。
          </p>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleGridDragEnd}
          >
            <SortableContext items={gridOrdered.map((s) => s.id)} strategy={rectSortingStrategy}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {gridOrdered.map((site) => (
                  <SortableSiteTile key={site.id} site={site} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 border-b border-border bg-muted/40 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((header) => {
                    const sortable = header.column.getCanSort();
                    return (
                      <th key={header.id} className="px-4 py-2.5 font-semibold">
                        {header.isPlaceholder ? null : sortable ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex items-center gap-1 hover:text-foreground"
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            <ArrowUpDown className="size-3 opacity-60" />
                          </button>
                        ) : (
                          flexRender(header.column.columnDef.header, header.getContext())
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-border">
              {table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className={`group transition-colors hover:bg-muted/40 ${
                    row.original.isVisible ? '' : 'opacity-60'
                  }`}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="max-w-[340px] px-4 py-2.5 align-middle">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <SiteSheet
        open={sheetOpen}
        site={editingSite}
        groups={groups}
        onOpenChange={setSheetOpen}
        onSaved={invalidateAll}
      />
    </div>
  );
}
