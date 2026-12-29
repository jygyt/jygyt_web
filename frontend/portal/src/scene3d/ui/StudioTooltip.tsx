import type { HoverInfo, TimePhase } from '../types';

interface StudioTooltipProps {
  hover: HoverInfo | null;
  phase: TimePhase;
}

export function StudioTooltip({ hover, phase }: StudioTooltipProps) {
  if (!hover) return null;

  const isNight = phase === 'night';
  const clampedX =
    typeof window !== 'undefined'
      ? Math.max(96, Math.min(window.innerWidth - 96, hover.x))
      : hover.x;
  const clampedY = Math.max(76, hover.y - 16);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed z-20 -translate-x-1/2 -translate-y-full rounded-2xl border px-3.5 py-2 text-center shadow-lg backdrop-blur-md transition-opacity duration-150 ${
        isNight
          ? 'border-indigo-200/20 bg-slate-900/80 text-amber-50'
          : 'border-white/70 bg-[#fffaf0]/90 text-[#4f3427]'
      }`}
      style={{ left: clampedX, top: clampedY }}
    >
      <div className="text-xs font-semibold leading-tight">{hover.label}</div>
      <div className={`mt-0.5 text-[11px] leading-tight ${isNight ? 'text-slate-300' : 'text-[#876451]'}`}>
        {hover.hint}
      </div>
    </div>
  );
}
