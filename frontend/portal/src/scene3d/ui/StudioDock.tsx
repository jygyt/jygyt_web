import { Download, Library, Monitor, Search, Smartphone, User } from 'lucide-react';
import type { PanelZone, TimePhase } from '../types';

interface StudioDockProps {
  phase: TimePhase;
  activePanel: PanelZone | null;
  softwareCount: number;
  showHint: boolean;
  onSelectPanel: (zone: PanelZone) => void;
}

const DOCK_ITEMS: Array<{ zone: PanelZone; label: string; Icon: typeof Monitor }> = [
  { zone: 'monitor', label: '我的作品', Icon: Monitor },
  { zone: 'laptop', label: '软件下载', Icon: Download },
  { zone: 'bookshelf', label: '资源导航', Icon: Library },
  { zone: 'phone', label: '我的 App', Icon: Smartphone },
  { zone: 'keyboard', label: '聚合搜索', Icon: Search },
  { zone: 'frame', label: '关于我', Icon: User },
];

export function StudioDock({
  phase,
  activePanel,
  softwareCount,
  showHint,
  onSelectPanel,
}: StudioDockProps) {
  const isNight = phase === 'night';

  return (
    <footer className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex flex-col items-center gap-2.5 px-3 sm:bottom-5">
      {showHint && (
        <p
          className={`pointer-events-none rounded-full border px-4 py-1 text-[11px] backdrop-blur-md transition-colors ${
            isNight
              ? 'border-white/15 bg-slate-900/65 text-slate-200/90'
              : 'border-white/65 bg-[#fff8eb]/85 text-[#664636]'
          }`}
        >
          拖动旋转 · 滚轮缩放 · 点击电脑、书架、键盘、窗户、音响与小猫互动
        </p>
      )}

      <nav
        aria-label="工作室快捷导航"
        className={`pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-3xl border p-1.5 shadow-xl backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-1 ${
          isNight
            ? 'border-white/15 bg-slate-900/80 text-slate-100 shadow-black/40'
            : 'border-white/75 bg-[#fffaf1]/92 text-[#56392c] shadow-amber-950/12'
        }`}
      >
        {DOCK_ITEMS.map(({ zone, label, Icon }) => {
          const active = activePanel === zone || (zone === 'frame' && activePanel === 'card');
          return (
            <button
              key={zone}
              type="button"
              onClick={() => onSelectPanel(zone)}
              className={`relative flex min-w-[54px] cursor-pointer flex-col items-center gap-1 rounded-2xl px-1.5 py-2 text-[10px] font-medium transition-all sm:min-w-[76px] sm:px-3 sm:text-xs ${
                active
                  ? isNight
                    ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40'
                    : 'bg-[#5a7056] text-white shadow-sm'
                  : isNight
                    ? 'hover:bg-white/10'
                    : 'hover:bg-[#e8ead9]'
              }`}
            >
              <Icon className="size-[19px] sm:size-5" />
              <span className="whitespace-nowrap">{label}</span>
              {zone === 'laptop' && softwareCount > 0 && (
                <span
                  className={`absolute right-1.5 top-1 rounded-full px-1.5 text-[9px] font-semibold tabular-nums ${
                    active
                      ? 'bg-white/25 text-white'
                      : isNight
                        ? 'bg-emerald-500/30 text-emerald-200'
                        : 'bg-[#5a7056]/15 text-[#496145]'
                  }`}
                >
                  {softwareCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </footer>
  );
}
