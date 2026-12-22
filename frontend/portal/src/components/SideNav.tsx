import { useState } from 'react';
import { Download, LayoutGrid, Menu, X } from 'lucide-react';
import type { ActiveNavView } from '@/stores/usePortalStore';
import type { NavGroup } from '@/types/portal';
import { resolveLucideIcon } from '@/utils/iconFallback';

interface SideNavProps {
  groups: NavGroup[];
  softwareCount: number;
  activeGroupId: ActiveNavView;
  autoHide: boolean;
  onSelect: (id: ActiveNavView) => void;
}

export function SideNav({ groups, softwareCount, activeGroupId, autoHide, onSelect }: SideNavProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = (
    <nav aria-label="导航分类" className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => {
          onSelect('all');
          setMobileOpen(false);
        }}
        className={`flex items-center gap-2.5 rounded-lg border-l-2 px-3 py-2 text-left text-sm transition-colors ${
          activeGroupId === 'all'
            ? 'border-emerald-400 bg-white/15 font-medium text-white'
            : 'border-transparent text-zinc-300 hover:bg-white/10 hover:text-white'
        }`}
      >
        <LayoutGrid className="size-4 shrink-0" />
        <span className="truncate">全部作品</span>
      </button>

      <button
        type="button"
        onClick={() => {
          onSelect('software');
          setMobileOpen(false);
        }}
        className={`flex items-center justify-between gap-2 rounded-lg border-l-2 px-3 py-2 text-left text-sm transition-colors ${
          activeGroupId === 'software'
            ? 'border-emerald-400 bg-white/15 font-medium text-white'
            : 'border-transparent text-zinc-300 hover:bg-white/10 hover:text-white'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Download className="size-4 shrink-0" />
          <span className="truncate">软件下载</span>
        </span>
        {softwareCount > 0 && (
          <span className="rounded-full bg-white/12 px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-200">
            {softwareCount}
          </span>
        )}
      </button>

      {groups.length > 0 && <div className="my-1 h-px bg-white/10" />}

      {groups.map((group) => {
        const Icon = resolveLucideIcon(group.icon);
        const active = activeGroupId === group.id;
        return (
          <button
            key={group.id}
            type="button"
            onClick={() => {
              onSelect(group.id);
              setMobileOpen(false);
            }}
            className={`flex items-center gap-2.5 rounded-lg border-l-2 px-3 py-2 text-left text-sm transition-colors ${
              active
                ? 'border-emerald-400 bg-white/15 font-medium text-white'
                : 'border-transparent text-zinc-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Icon className="size-4 shrink-0" />
            <span className="truncate">{group.name}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* 移动端左上角抽屉触发器 */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-label="打开分类菜单"
        title="分类菜单"
        className="portal-glass fixed left-4 top-4 z-30 inline-flex size-9 items-center justify-center rounded-full text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 md:hidden"
      >
        <Menu className="size-4" />
      </button>

      {/* 移动端滑出抽屉 */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="portal-glass-panel relative flex h-full w-64 flex-col p-4 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-sm font-semibold text-white">分类导航</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="关闭分类菜单"
                className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>
            {navItems}
          </aside>
        </div>
      )}

      {/* 桌面端左侧栏（支持自动隐藏，贴边悬停呼出） */}
      <div className="group/side fixed bottom-0 left-0 top-0 z-20 hidden w-4 md:block">
        <aside
          className={`portal-glass-panel fixed left-3 top-1/2 w-44 -translate-y-1/2 rounded-2xl p-2.5 shadow-xl transition-all duration-200 ${
            autoHide
              ? '-translate-x-[calc(100%+16px)] opacity-0 group-hover/side:translate-x-0 group-hover/side:opacity-100 focus-within:translate-x-0 focus-within:opacity-100'
              : 'translate-x-0 opacity-100'
          }`}
        >
          <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            分类导航
          </div>
          {navItems}
        </aside>
        {autoHide && (
          <div
            aria-hidden="true"
            className="fixed left-1 top-1/2 h-14 w-1 -translate-y-1/2 rounded-full bg-white/30 transition-opacity group-hover/side:opacity-0"
          />
        )}
      </div>
    </>
  );
}
