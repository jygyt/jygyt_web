import { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { useNavigate } from '@tanstack/react-router';
import {
  ExternalLink,
  FolderKanban,
  Globe,
  History,
  Image,
  LayoutDashboard,
  Moon,
  Package,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useThemeStore } from '@/stores/useThemeStore';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const navigate = useNavigate();
  const { theme, toggleTheme } = useThemeStore();
  const [search, setSearch] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const go = (to: '/' | '/sites' | '/software' | '/groups' | '/media' | '/snapshots' | '/settings') => {
    onOpenChange(false);
    setSearch('');
    void navigate({ to });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg overflow-hidden p-0">
        <DialogTitle className="sr-only">全局命令面板</DialogTitle>
        <DialogDescription className="sr-only">搜索并快速跳转到后台任意页面或操作</DialogDescription>
        <Command className="bg-popover text-popover-foreground">
          <div className="flex items-center border-b border-border px-3">
            <Search className="mr-2 size-4 shrink-0 text-muted-foreground" />
            <Command.Input
              value={search}
              onValueChange={setSearch}
              placeholder="输入页面名称或快捷指令..."
              className="flex h-11 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>

          <Command.List className="max-h-72 overflow-y-auto p-1.5">
            <Command.Empty className="py-8 text-center text-xs text-muted-foreground">
              未找到匹配的页面或命令
            </Command.Empty>

            <Command.Group
              heading="页面导航"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              <Command.Item
                onSelect={() => go('/')}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm aria-selected:bg-accent"
              >
                <LayoutDashboard className="size-4 text-muted-foreground" />
                <span>概览仪表盘</span>
              </Command.Item>
              <Command.Item
                onSelect={() => go('/sites')}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm aria-selected:bg-accent"
              >
                <Globe className="size-4 text-muted-foreground" />
                <span>作品与资源管理</span>
              </Command.Item>
              <Command.Item
                onSelect={() => go('/software')}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm aria-selected:bg-accent"
              >
                <Package className="size-4 text-muted-foreground" />
                <span>软件发布与下载管理</span>
              </Command.Item>
              <Command.Item
                onSelect={() => go('/groups')}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm aria-selected:bg-accent"
              >
                <FolderKanban className="size-4 text-muted-foreground" />
                <span>分类管理</span>
              </Command.Item>
              <Command.Item
                onSelect={() => go('/media')}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm aria-selected:bg-accent"
              >
                <Image className="size-4 text-muted-foreground" />
                <span>壁纸与图标素材库</span>
              </Command.Item>
              <Command.Item
                onSelect={() => go('/snapshots')}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm aria-selected:bg-accent"
              >
                <History className="size-4 text-muted-foreground" />
                <span>快照回滚与备份</span>
              </Command.Item>
              <Command.Item
                onSelect={() => go('/settings')}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm aria-selected:bg-accent"
              >
                <Settings className="size-4 text-muted-foreground" />
                <span>系统设置</span>
              </Command.Item>
            </Command.Group>

            <Command.Group
              heading="快捷操作"
              className="mt-1 border-t border-border pt-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              <Command.Item
                onSelect={() => {
                  toggleTheme();
                  onOpenChange(false);
                }}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm aria-selected:bg-accent"
              >
                {theme === 'dark' ? (
                  <Sun className="size-4 text-muted-foreground" />
                ) : (
                  <Moon className="size-4 text-muted-foreground" />
                )}
                <span>切换为{theme === 'dark' ? '浅色' : '深色'}主题</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  window.open('/', '_blank', 'noopener,noreferrer');
                  onOpenChange(false);
                }}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm aria-selected:bg-accent"
              >
                <ExternalLink className="size-4 text-muted-foreground" />
                <span>打开前台导航门户</span>
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
