import { Github, Home, Search, User } from 'lucide-react';
import type { PanelZone, TimePhase } from '../types';

interface StudioDockProps {
  phase: TimePhase;
  activePanel: PanelZone | null;
  isFocused: boolean;
  githubUrl?: string;
  onHomeClick: () => void;
  onSelectPanel: (zone: PanelZone) => void;
}

export function StudioDock({
  phase,
  activePanel,
  isFocused,
  githubUrl,
  onHomeClick,
  onSelectPanel,
}: StudioDockProps) {
  const isNight = phase === 'night';

  const isHomeActive = !activePanel && !isFocused;
  const btnBase = isNight
    ? 'text-slate-200 hover:bg-white/12'
    : 'text-[#44392e] hover:bg-white/65';
  const activeCls = isNight
    ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/35'
    : 'bg-[#ebe2d2] text-[#4c5737] shadow-xs';

  return (
    <footer className="pointer-events-none fixed inset-x-0 bottom-5 z-20 flex justify-center px-4 sm:bottom-6">
      <nav
        aria-label="工作室快捷栏"
        className={`pointer-events-auto flex items-center gap-3 rounded-full border px-4 py-2 shadow-xl backdrop-blur-xl sm:gap-5 sm:px-5 ${
          isNight
            ? 'border-white/18 bg-slate-900/68 shadow-black/45'
            : 'border-white/75 bg-white/52 shadow-[#8d5c40]/15'
        }`}
      >
        <button
          type="button"
          onClick={onHomeClick}
          title={isFocused || activePanel ? '回到工作室全景' : '查看我的作品集'}
          aria-label={isFocused || activePanel ? '回到工作室全景' : '查看我的作品集'}
          className={`flex h-9 w-11 cursor-pointer items-center justify-center rounded-full transition-all ${
            isHomeActive || activePanel === 'monitor' ? activeCls : btnBase
          }`}
        >
          <Home className="size-[19px]" />
        </button>

        <button
          type="button"
          onClick={() => onSelectPanel('keyboard')}
          title="全站聚合搜索（快捷键 /）"
          aria-label="全站聚合搜索"
          className={`flex h-9 w-11 cursor-pointer items-center justify-center rounded-full transition-all ${
            activePanel === 'keyboard' ? activeCls : btnBase
          }`}
        >
          <Search className="size-[19px]" />
        </button>

        <button
          type="button"
          onClick={() => onSelectPanel('frame')}
          title="关于我与工作室档案"
          aria-label="关于我与工作室档案"
          className={`flex h-9 w-11 cursor-pointer items-center justify-center rounded-full transition-all ${
            activePanel === 'frame' || activePanel === 'card' ? activeCls : btnBase
          }`}
        >
          <User className="size-[19px]" />
        </button>

        {githubUrl ? (
          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="GitHub 主页"
            aria-label="打开 GitHub 主页"
            className={`flex h-9 w-11 items-center justify-center rounded-full transition-all ${btnBase}`}
          >
            <Github className="size-[19px]" />
          </a>
        ) : (
          <button
            type="button"
            onClick={() => onSelectPanel('card')}
            title="联系方式与名片"
            aria-label="联系方式与名片"
            className={`flex h-9 w-11 cursor-pointer items-center justify-center rounded-full transition-all ${btnBase}`}
          >
            <Github className="size-[19px]" />
          </button>
        )}
      </nav>
    </footer>
  );
}
