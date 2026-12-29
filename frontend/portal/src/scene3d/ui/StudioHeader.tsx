import {
  Box,
  Clock,
  CloudRain,
  CloudSun,
  Moon,
  RotateCcw,
  Shield,
  Snowflake,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { TimeMode, TimePhase, WeatherKind } from '../types';

interface StudioHeaderProps {
  title: string;
  tagline: string;
  timeMode: TimeMode;
  phase: TimePhase;
  weather: WeatherKind;
  audioAllowed: boolean;
  audioPlaying: boolean;
  isFocused: boolean;
  onCycleTimeMode: () => void;
  onCycleWeather: () => void;
  onToggleAudio: () => void;
  onResetView: () => void;
  onSwitchTo2D: () => void;
}

const TIME_LABELS: Record<TimeMode, string> = {
  auto: '自动昼夜',
  day: '白昼',
  sunset: '黄昏',
  night: '夜晚',
};

const WEATHER_LABELS: Record<WeatherKind, string> = {
  clear: '晴朗',
  rain: '细雨',
  snow: '飘雪',
};

export function StudioHeader({
  title,
  tagline,
  timeMode,
  phase,
  weather,
  audioAllowed,
  audioPlaying,
  isFocused,
  onCycleTimeMode,
  onCycleWeather,
  onToggleAudio,
  onResetView,
  onSwitchTo2D,
}: StudioHeaderProps) {
  const isNight = phase === 'night';

  const pillBtn = isNight
    ? 'border-white/15 bg-slate-900/65 text-slate-100 hover:bg-slate-800/85'
    : 'border-white/65 bg-white/75 text-[#54382a] hover:bg-white/95';

  const TimeIcon =
    timeMode === 'auto'
      ? Clock
      : timeMode === 'day'
        ? Sun
        : timeMode === 'sunset'
          ? Sunset
          : Moon;

  const WeatherIcon =
    weather === 'clear' ? CloudSun : weather === 'rain' ? CloudRain : Snowflake;

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-3 p-4 sm:items-center sm:p-7">
      <div
        className={`pointer-events-auto flex min-w-0 items-center gap-3 ${
          isNight ? 'text-amber-50' : 'text-[#55382a]'
        }`}
      >
        <span
          className={`flex size-10 shrink-0 items-center justify-center rounded-2xl border shadow-sm backdrop-blur-md ${
            isNight
              ? 'border-white/15 bg-slate-900/60 text-amber-300'
              : 'border-white/70 bg-white/75 text-[#5a7056]'
          }`}
        >
          <Box className="size-5" />
        </span>
        <div className="min-w-0">
          <h1 className="truncate text-base font-bold leading-tight sm:text-lg">{title}</h1>
          <p
            className={`truncate text-[10px] font-medium tracking-[0.26em] ${
              isNight ? 'text-slate-300/80' : 'text-[#7b5947]/85'
            }`}
          >
            {tagline}
          </p>
        </div>
      </div>

      <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
        {isFocused && (
          <button
            type="button"
            onClick={onResetView}
            title="重置全景视角"
            aria-label="重置全景视角"
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-sm backdrop-blur-md transition-colors ${pillBtn}`}
          >
            <RotateCcw className="size-3.5" />
            <span className="hidden md:inline">全景</span>
          </button>
        )}

        <button
          type="button"
          onClick={onCycleTimeMode}
          title={`昼夜光照：${TIME_LABELS[timeMode]}（点击切换）`}
          aria-label={`切换昼夜模式，当前：${TIME_LABELS[timeMode]}`}
          className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-sm backdrop-blur-md transition-colors ${pillBtn}`}
        >
          <TimeIcon className="size-3.5" />
          <span className="hidden sm:inline">{TIME_LABELS[timeMode]}</span>
        </button>

        <button
          type="button"
          onClick={onCycleWeather}
          title={`窗外天气：${WEATHER_LABELS[weather]}（点击切换）`}
          aria-label={`切换窗外天气，当前：${WEATHER_LABELS[weather]}`}
          className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-sm backdrop-blur-md transition-colors ${pillBtn}`}
        >
          <WeatherIcon className="size-3.5" />
          <span className="hidden sm:inline">{WEATHER_LABELS[weather]}</span>
        </button>

        {audioAllowed && (
          <button
            type="button"
            onClick={onToggleAudio}
            title={audioPlaying ? '关闭环境音效' : '开启治愈环境音效'}
            aria-label={audioPlaying ? '关闭环境音效' : '开启治愈环境音效'}
            className={`inline-flex size-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-md transition-colors ${
              audioPlaying
                ? isNight
                  ? 'border-emerald-400/50 bg-emerald-500/25 text-emerald-200'
                  : 'border-[#5a7056]/40 bg-[#5a7056]/15 text-[#3e523b]'
                : pillBtn
            }`}
          >
            {audioPlaying ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
          </button>
        )}

        <a
          href="/admin/"
          title="后台管理"
          aria-label="进入后台管理"
          className={`hidden size-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-md transition-colors sm:inline-flex ${pillBtn}`}
        >
          <Shield className="size-4" />
        </a>

        <div
          role="group"
          aria-label="显示模式切换"
          className={`flex items-center rounded-full border p-1 text-xs font-semibold shadow-sm backdrop-blur-md ${
            isNight
              ? 'border-white/15 bg-slate-900/75 text-slate-200'
              : 'border-white/75 bg-white/80 text-[#5a3d2f]'
          }`}
        >
          <button
            type="button"
            onClick={onSwitchTo2D}
            className={`cursor-pointer rounded-full px-3.5 py-1.5 transition-colors ${
              isNight ? 'hover:bg-white/10' : 'hover:bg-[#5a7056]/10'
            }`}
          >
            2D
          </button>
          <span
            aria-current="page"
            className="rounded-full bg-[#5a7056] px-3.5 py-1.5 text-white shadow-xs"
          >
            3D
          </span>
        </div>
      </div>
    </header>
  );
}
