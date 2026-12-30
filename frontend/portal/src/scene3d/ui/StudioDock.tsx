import { Home, Search, UserRound } from 'lucide-react';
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
    <footer className="pointer-events-none fixed inset-x-0 bottom-5 z-20 flex justify-center px-4 sm:bottom-[27px]">
      <nav
        aria-label="工作室快捷栏"
        className={`pointer-events-auto flex items-center gap-3 rounded-full border px-4 py-2 shadow-xl backdrop-blur-xl sm:gap-10 sm:px-[38px] sm:py-[10px] ${
          isNight
            ? 'border-white/18 bg-slate-900/68 shadow-black/45'
            : 'border-white/75 bg-[#fff3e9]/36 shadow-[#8d5c40]/15'
        }`}
      >
        <button
          type="button"
          onClick={onHomeClick}
          title="回到工作室全景"
          aria-label="回到工作室全景"
          className={`flex h-9 w-11 sm:h-[50px] sm:w-[72px] cursor-pointer items-center justify-center rounded-full transition-all ${
            isHomeActive || activePanel === 'monitor' ? activeCls : btnBase
          }`}
        >
          <Home className="size-[19px] sm:size-8" />
        </button>

        <button
          type="button"
          onClick={() => onSelectPanel('keyboard')}
          title="全站聚合搜索（快捷键 /）"
          aria-label="全站聚合搜索"
          className={`flex h-9 w-11 sm:h-[50px] sm:w-[72px] cursor-pointer items-center justify-center rounded-full transition-all ${
            activePanel === 'keyboard' ? activeCls : btnBase
          }`}
        >
          <Search className="size-[19px] sm:size-8" />
        </button>

        <button
          type="button"
          onClick={() => onSelectPanel('frame')}
          title="关于我与工作室档案"
          aria-label="关于我与工作室档案"
          className={`flex h-9 w-11 sm:h-[50px] sm:w-[72px] cursor-pointer items-center justify-center rounded-full transition-all ${
            activePanel === 'frame' || activePanel === 'card' ? activeCls : btnBase
          }`}
        >
          <UserRound className="size-[19px] sm:size-8" />
        </button>

        {githubUrl ? (
          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="GitHub 主页"
            aria-label="打开 GitHub 主页"
            className={`flex h-9 w-11 sm:h-[50px] sm:w-[72px] items-center justify-center rounded-full transition-all ${btnBase}`}
          >
            <GitHubIcon />
          </a>
        ) : (
          <button
            type="button"
            onClick={() => onSelectPanel('card')}
            title="联系方式与名片"
            aria-label="联系方式与名片"
            className={`flex h-9 w-11 sm:h-[50px] sm:w-[72px] cursor-pointer items-center justify-center rounded-full transition-all ${btnBase}`}
          >
            <GitHubIcon />
          </button>
        )}
      </nav>
    </footer>
  );
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-[19px] sm:size-8" fill="currentColor" aria-hidden="true">
      <path d="M12 .6a11.7 11.7 0 0 0-3.7 22.8c.6.1.8-.25.8-.56v-2.2c-3.28.7-3.96-1.38-3.96-1.38-.53-1.37-1.3-1.73-1.3-1.73-1.07-.74.08-.72.08-.72 1.19.09 1.81 1.21 1.81 1.21 1.05 1.8 2.75 1.28 3.42.98.1-.76.41-1.28.75-1.57-2.6-.3-5.34-1.3-5.34-5.82 0-1.29.46-2.34 1.21-3.17-.12-.29-.52-1.49.12-3.12 0 0 .99-.32 3.23 1.21a11.2 11.2 0 0 1 5.9 0c2.24-1.53 3.22-1.21 3.22-1.21.64 1.63.24 2.83.12 3.12a4.57 4.57 0 0 1 1.21 3.17c0 4.53-2.75 5.52-5.36 5.81.43.37.8 1.08.8 2.18v3.24c0 .31.21.67.81.56A11.7 11.7 0 0 0 12 .6Z" />
    </svg>
  );
}
