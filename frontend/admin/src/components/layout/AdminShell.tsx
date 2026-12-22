import { useState } from 'react';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Compass,
  ExternalLink,
  FolderKanban,
  Globe,
  History,
  Image,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/controls';
import { adminApi, type UserProfile } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useThemeStore } from '@/stores/useThemeStore';
import { CommandPalette } from './CommandPalette';

const NAV_GROUPS = [
  {
    label: '内容管理',
    items: [
      { to: '/' as const, label: '概览仪表盘', icon: LayoutDashboard },
      { to: '/sites' as const, label: '作品与资源', icon: Globe },
      { to: '/software' as const, label: '软件发布', icon: Package },
      { to: '/groups' as const, label: '分类管理', icon: FolderKanban },
      { to: '/media' as const, label: '素材库', icon: Image },
    ],
  },
  {
    label: '系统与安全',
    items: [
      { to: '/snapshots' as const, label: '快照与备份', icon: History },
      { to: '/settings' as const, label: '系统设置', icon: Settings },
    ],
  },
];

export function AdminShell({ user }: { user: UserProfile }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { theme, toggleTheme } = useThemeStore();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = async () => {
    try {
      await adminApi.logout();
    } finally {
      queryClient.clear();
      toast.success('已安全退出登录');
      void navigate({ to: '/login' });
    }
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center gap-2.5 border-b border-border px-4">
        <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Compass className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight">导航站控制台</p>
          <p className="truncate text-[11px] text-muted-foreground">Shadcn Admin</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3">
        {NAV_GROUPS.map((group, idx) => (
          <div key={group.label} className={idx > 0 ? 'mt-5' : ''}>
            <p className="mb-1 px-3 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
              {group.label}
            </p>
            <nav className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const normalized = pathname.replace(/^\/admin/, '') || '/';
                const isActive =
                  item.to === '/'
                    ? normalized === '/' || normalized === ''
                    : normalized.startsWith(item.to);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      'flex items-center gap-2.5 rounded-md border-l-2 px-3 py-1.5 text-sm transition-colors',
                      isActive
                        ? 'border-primary bg-muted/70 font-medium text-foreground'
                        : 'border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground',
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        ))}
      </div>

      <div className="border-t border-border p-3">
        <div className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-foreground">{user.nickname}</p>
            <p className="truncate text-[11px] text-muted-foreground">@{user.username}</p>
          </div>
          <Tooltip content="退出登录" side="top">
            <Button
              variant="ghost"
              size="icon"
              aria-label="退出登录"
              onClick={() => void handleLogout()}
            >
              <LogOut className="size-4" />
            </Button>
          </Tooltip>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* 桌面端固定宽度侧栏 (w-60 = 240px) */}
      <aside className="hidden w-60 shrink-0 border-r border-border bg-card lg:block">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* 移动端侧栏抽屉 */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative h-full w-60 bg-card shadow-2xl">
            <Button
              variant="ghost"
              size="icon"
              aria-label="关闭侧栏"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-2 top-3"
            >
              <X className="size-4" />
            </Button>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* 右侧主容器 */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 lg:px-6">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="打开导航菜单"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden"
            >
              <Menu className="size-4" />
            </Button>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="inline-flex h-8 w-52 items-center justify-between rounded-md border border-input bg-card px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-64"
            >
              <span className="inline-flex items-center gap-1.5">
                <Search className="size-3.5" />
                <span>快速跳转或搜索...</span>
              </span>
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                Ctrl K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <Tooltip content="在新标签页预览前台门户">
              <Button variant="ghost" size="sm" asChild>
                <a href="/" target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-3.5" />
                  <span className="hidden sm:inline">预览前台</span>
                </a>
              </Button>
            </Tooltip>

            <Tooltip content={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}>
              <Button
                variant="ghost"
                size="icon"
                aria-label={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}
                onClick={toggleTheme}
              >
                {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </Button>
            </Tooltip>
          </div>
        </header>

        <main className="mx-auto w-full max-w-screen-2xl flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} />
    </div>
  );
}
