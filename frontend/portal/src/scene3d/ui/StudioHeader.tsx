import { useEffect, useRef, useState } from 'react';
import {
  Clock,
  CloudRain,
  CloudSun,
  Moon,
  RotateCcw,
  Settings,
  Shield,
  Smartphone,
  Snowflake,
  Sun,
  Sunset,
  Volume2,
} from 'lucide-react';
import type { PanelZone, TimeMode, TimePhase, WeatherKind } from '../types';

interface StudioHeaderProps {
  title: string;
  timeMode: TimeMode;
  phase: TimePhase;
  weather: WeatherKind;
  audioAllowed: boolean;
  audioPlaying: boolean;
  isFocused: boolean;
  onSelectTimeMode: (mode: TimeMode) => void;
  onSelectWeather: (weather: WeatherKind) => void;
  onToggleAudio: () => void;
  onOpenPanel: (zone: PanelZone) => void;
  onResetView: () => void;
  onSwitchTo2D: () => void;
}

export function StudioHeader({
  title,
  timeMode,
  phase,
  weather,
  audioAllowed,
  audioPlaying,
  isFocused,
  onSelectTimeMode,
  onSelectWeather,
  onToggleAudio,
  onOpenPanel,
  onResetView,
  onSwitchTo2D,
}: StudioHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  const isNight = phase === 'night';

  const circleBtn = isNight
    ? 'border-white/15 bg-slate-900/65 text-slate-100 hover:bg-slate-800/85'
    : 'border-white/75 bg-[#fff8f2]/60 text-[#473c32] hover:bg-white/95';

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-3 px-4 py-4 sm:pl-12 sm:pr-9 sm:py-6">
      {/* Editorial minimalist brand lockup matching reference mockup */}
      <div
        className={`pointer-events-auto flex min-w-0 items-center gap-2.5 sm:gap-4 ${
          isNight ? 'text-amber-50' : 'text-[#3c342b]'
        }`}
      >
        <svg
          viewBox="0 0 28 28"
          className={`size-7 shrink-0 sm:size-[50px] ${isNight ? 'text-amber-200' : 'text-[#67724d]'}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinejoin="round"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M14 1.5 25.5 8 14 14.6 14 27 2.5 20.5 2.5 9.1 Z" />
          <path d="M2.5 9.1 14 14.6M25.5 8v4.1L19 16" />
        </svg>
        <h1 className="truncate text-base font-bold tracking-[0.14em] sm:text-[25px] sm:font-semibold sm:-translate-y-[3px]">{title}</h1>
      </div>

      {/* Minimalist top-right chrome: [2D | 3D] + Audio + Settings Gear */}
      <div ref={menuRef} className="pointer-events-auto relative flex items-center gap-2 sm:gap-5 sm:-translate-y-[2px]">
        {isFocused && (
          <button
            type="button"
            onClick={onResetView}
            title="回到全景视角"
            aria-label="回到全景视角"
            className={`inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium shadow-xs backdrop-blur-md transition-colors ${circleBtn}`}
          >
            <RotateCcw className="size-3.5" />
            <span className="hidden sm:inline">全景</span>
          </button>
        )}

        <div
          role="group"
          aria-label="显示模式切换"
          className={`flex items-center rounded-full border p-1 text-xs sm:text-lg font-medium shadow-xs backdrop-blur-md ${
            isNight
              ? 'border-white/15 bg-slate-900/75 text-slate-200'
              : 'border-white/80 bg-[#fff8f2]/65 text-[#4e4236]'
          }`}
        >
          <button
            type="button"
            onClick={onSwitchTo2D}
            className={`cursor-pointer rounded-full px-3 py-1 transition-colors sm:px-[16px] ${
              isNight ? 'hover:bg-white/10' : 'hover:bg-black/5'
            }`}
          >
            2D
          </button>
          <span
            aria-current="page"
            className="rounded-full bg-[#67724d] px-3 py-1 text-white shadow-xs sm:px-[20px]"
          >
            3D
          </span>
        </div>

        {audioAllowed && (
          <button
            type="button"
            aria-pressed={audioPlaying}
            onClick={onToggleAudio}
            title={audioPlaying ? '关闭环境音效' : '开启治愈环境音效'}
            aria-label={audioPlaying ? '关闭环境音效' : '开启治愈环境音效'}
            className={`inline-flex size-9 sm:h-[46px] sm:w-12 cursor-pointer items-center justify-center rounded-full border shadow-xs backdrop-blur-md transition-colors ${
              audioPlaying
                ? isNight
                  ? 'border-emerald-400/50 bg-emerald-500/25 text-emerald-200'
                  : 'border-[#67724d]/45 bg-[#67724d]/15 text-[#495335]'
                : circleBtn
            }`}
          >
            <Volume2 className="size-4 sm:size-6" />
          </button>
        )}

        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          title="氛围与工作室设置"
          aria-label="打开氛围与工作室设置"
          aria-expanded={menuOpen}
          className={`inline-flex size-9 sm:h-[46px] sm:w-12 cursor-pointer items-center justify-center rounded-full border shadow-xs backdrop-blur-md transition-colors ${
            menuOpen
              ? isNight
                ? 'border-white/30 bg-slate-800 text-white'
                : 'border-[#67724d]/45 bg-white text-[#495335]'
              : circleBtn
          }`}
        >
          <Settings className="size-4 sm:size-6" />
        </button>

        {/* Compact Settings / Atmosphere Popover */}
        {menuOpen && (
          <div
            role="dialog"
            aria-label="工作室氛围与快捷设置"
            className={`absolute right-0 top-14 w-72 rounded-3xl border p-4 shadow-2xl backdrop-blur-xl ${
              isNight
                ? 'border-white/15 bg-slate-900/92 text-slate-100'
                : 'border-white/85 bg-[#fffaf3]/96 text-[#44392e]'
            }`}
          >
            <div className="space-y-3.5">
              <div>
                <div className="mb-1.5 text-[11px] font-semibold opacity-70">昼夜光线</div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      ['auto', '自动', Clock],
                      ['day', '白昼', Sun],
                      ['sunset', '黄昏', Sunset],
                      ['night', '夜晚', Moon],
                    ] as const
                  ).map(([id, label, Icon]) => {
                    const active = timeMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onSelectTimeMode(id)}
                        className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-[#67724d] text-white'
                            : isNight
                              ? 'bg-white/8 text-slate-200 hover:bg-white/15'
                              : 'bg-[#f1e5d6] text-[#554739] hover:bg-[#e6d7c4]'
                        }`}
                      >
                        <Icon className="size-3.5" />
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold opacity-70">窗外天气</div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['clear', '晴朗', CloudSun],
                      ['rain', '细雨', CloudRain],
                      ['snow', '飘雪', Snowflake],
                    ] as const
                  ).map(([id, label, Icon]) => {
                    const active = weather === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onSelectWeather(id)}
                        className={`flex cursor-pointer items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-[#67724d] text-white'
                            : isNight
                              ? 'bg-white/8 text-slate-200 hover:bg-white/15'
                              : 'bg-[#f1e5d6] text-[#554739] hover:bg-[#e6d7c4]'
                        }`}
                      >
                        <Icon className="size-3.5" />
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className={`flex items-center justify-between gap-2 border-t pt-3 ${
                  isNight ? 'border-white/10' : 'border-[#eadcc9]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenPanel('phone');
                  }}
                  className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium transition-colors ${
                    isNight ? 'bg-white/8 hover:bg-white/15' : 'bg-[#f1e5d6] hover:bg-[#e6d7c4]'
                  }`}
                >
                  <Smartphone className="size-3.5" />
                  我的 App
                </button>
                <a
                  href="/admin/"
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium transition-colors ${
                    isNight ? 'bg-white/8 hover:bg-white/15' : 'bg-[#f1e5d6] hover:bg-[#e6d7c4]'
                  }`}
                >
                  <Shield className="size-3.5" />
                  管理后台
                </a>
              </div>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
