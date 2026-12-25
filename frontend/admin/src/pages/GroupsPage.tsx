import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  CheckCircle2,
  CircleDashed,
  FolderKanban,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch, Tooltip } from '@/components/ui/controls';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { EmptyState, Skeleton, ToneBadge } from '@/components/ui/primitives';
import { adminApi, type AdminGroupItem } from '@/lib/api';
import { LUCIDE_ICON_NAMES, resolveLucideIcon } from '@/lib/icons';

function SortableGroupRow({
  item,
  onEdit,
  onDelete,
}: {
  item: AdminGroupItem;
  onEdit: (g: AdminGroupItem) => void;
  onDelete: (g: AdminGroupItem) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: item.id });
  const GroupIcon = resolveLucideIcon(item.icon);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40 ${
        item.isVisible ? '' : 'opacity-60'
      }`}
    >
      <button
        type="button"
        aria-label="拖拽排序"
        className="cursor-grab text-muted-foreground hover:text-foreground"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button>

      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
        <GroupIcon className="size-4" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{item.name}</p>
        <p className="text-xs text-muted-foreground">图标：{item.icon}</p>
      </div>

      <span className="w-20 text-right text-xs text-muted-foreground tabular-nums">
        {item.siteCount} 项
      </span>

      <div className="w-20">
        {item.isVisible ? (
          <ToneBadge tone="success">
            <CheckCircle2 className="size-3" />
            公开
          </ToneBadge>
        ) : (
          <ToneBadge tone="neutral">
            <CircleDashed className="size-3" />
            隐藏
          </ToneBadge>
        )}
      </div>

      <div className="flex items-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:focus-within:opacity-100 sm:group-hover:opacity-100">
        <Tooltip content="编辑分类" side="left">
          <Button variant="ghost" size="icon" aria-label="编辑分类" onClick={() => onEdit(item)}>
            <Pencil className="size-3.5" />
          </Button>
        </Tooltip>
        <Tooltip content="删除分类" side="left">
          <Button
            variant="ghost"
            size="icon"
            aria-label="删除分类"
            className="text-destructive hover:text-destructive"
            onClick={() => onDelete(item)}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </Tooltip>
      </div>
    </li>
  );
}

export function GroupsPage() {
  const queryClient = useQueryClient();
  const { data: groups = [], isLoading } = useQuery({
    queryKey: ['admin-groups'],
    queryFn: adminApi.listGroups,
  });

  const [ordered, setOrdered] = useState<AdminGroupItem[]>([]);
  const [editing, setEditing] = useState<AdminGroupItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('Sparkles');
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    setOrdered(groups);
  }, [groups]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const invalidateRelated = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-groups'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-sites'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-snapshots'] });
  };

  const saveMut = useMutation({
    mutationFn: () =>
      editing
        ? adminApi.updateGroup(editing.id, { name: name.trim(), icon, isVisible })
        : adminApi.createGroup({ name: name.trim(), icon, isVisible }),
    onSuccess: () => {
      toast.success(editing ? '分类已更新' : '分类已创建');
      setModalOpen(false);
      invalidateRelated();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: adminApi.deleteGroup,
    onSuccess: () => {
      toast.success('分类已删除');
      invalidateRelated();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const reorderMut = useMutation({
    mutationFn: adminApi.reorderGroups,
    onSuccess: () => {
      toast.success('分类排序已保存');
      invalidateRelated();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      setOrdered(groups);
    },
  });

  const openNew = () => {
    setEditing(null);
    setName('');
    setIcon('Sparkles');
    setIsVisible(true);
    setModalOpen(true);
  };

  const openEdit = (g: AdminGroupItem) => {
    setEditing(g);
    setName(g.name);
    setIcon(g.icon);
    setIsVisible(g.isVisible);
    setModalOpen(true);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = ordered.findIndex((g) => g.id === active.id);
    const newIdx = ordered.findIndex((g) => g.id === over.id);
    if (oldIdx === -1 || newIdx === -1) return;
    const next = arrayMove(ordered, oldIdx, newIdx);
    setOrdered(next);
    reorderMut.mutate(next.map((g) => g.id));
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight leading-tight">分类管理</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            拖拽行首手柄调整前台侧栏展示顺序，支持按分类控制显示或隐藏。
          </p>
        </div>
        <Button size="sm" onClick={openNew}>
          <Plus className="size-3.5" />
          新建分类
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center gap-3 border-b border-border bg-muted/40 px-4 py-2.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span className="w-4" />
          <span className="flex-1">分类名称</span>
          <span className="w-20 text-right">作品数</span>
          <span className="w-20">状态</span>
          <span className="w-16 text-right">操作</span>
        </div>

        {isLoading ? (
          <div className="space-y-3 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : ordered.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="size-5" />}
            title="还没有创建任何分类"
            description="先创建一个分类（如“个人作品”或“常用工具”），再向其中添加展示项目。"
            action={
              <Button size="sm" onClick={openNew}>
                <Plus className="size-3.5" />
                新建第一个分类
              </Button>
            }
          />
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={ordered.map((g) => g.id)} strategy={verticalListSortingStrategy}>
              <ul className="divide-y divide-border">
                {ordered.map((g) => (
                  <SortableGroupRow
                    key={g.id}
                    item={g}
                    onEdit={openEdit}
                    onDelete={(target) => {
                      if (
                        window.confirm(
                          `确认删除分类「${target.name}」及其下的 ${target.siteCount} 个作品吗？`,
                        )
                      ) {
                        delMut.mutate(target.id);
                      }
                    }}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}
      </div>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogTitle className="text-base font-semibold">
            {editing ? '编辑分类' : '新建分类'}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">
            设置前台左侧栏显示的分类名称与图标标识。
          </DialogDescription>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) {
                toast.error('请输入分类名称');
                return;
              }
              saveMut.mutate();
            }}
            className="mt-5 space-y-4"
          >
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">分类名称 *</label>
              <Input
                maxLength={64}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：个人作品"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">图标（Lucide）</label>
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                {LUCIDE_ICON_NAMES.map((ic) => {
                  const Ic = resolveLucideIcon(ic);
                  return (
                    <button
                      key={ic}
                      type="button"
                      onClick={() => setIcon(ic)}
                      title={ic}
                      className={`flex flex-col items-center gap-1 rounded-md border px-2 py-2 text-[10px] transition-colors ${
                        icon === ic
                          ? 'border-primary bg-primary/10 font-medium text-primary'
                          : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      <Ic className="size-4" />
                      <span className="w-full truncate text-center">{ic}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2.5">
              <div>
                <p className="text-sm font-medium">在前台公开展示</p>
                <p className="text-xs text-muted-foreground">关闭后该分类及下属站点仅后台可见</p>
              </div>
              <Switch checked={isVisible} onCheckedChange={setIsVisible} />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={saveMut.isPending}>
                {saveMut.isPending ? '保存中...' : '保存'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
