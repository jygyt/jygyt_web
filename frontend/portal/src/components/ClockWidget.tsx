import { useEffect, useState } from 'react';
import { formatClockDate, formatClockTime } from '@/utils/lunar';

interface ClockWidgetProps {
  visible: boolean;
  is24Hour: boolean;
  showSeconds: boolean;
  showLunar: boolean;
  minimalMode: boolean;
  onToggleMinimal: () => void;
}

export function ClockWidget({
  visible,
  is24Hour,
  showSeconds,
  showLunar,
  minimalMode,
  onToggleMinimal,
}: ClockWidgetProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!visible) return null;

  return (
    <div className="flex flex-col items-center select-none">
      <button
        type="button"
        onClick={onToggleMinimal}
        title={minimalMode ? '点击退出极简模式' : '点击进入极简模式'}
        aria-label={minimalMode ? '退出极简模式' : '进入极简模式'}
        className="group rounded-2xl px-4 py-1 text-center transition-transform duration-180 hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        <div className="portal-text-shadow text-5xl font-semibold tracking-tight leading-tight text-white tabular-nums sm:text-6xl">
          {formatClockTime(now, is24Hour, showSeconds)}
        </div>
        <div className="portal-text-shadow mt-1.5 text-sm font-normal text-zinc-200/90">
          {formatClockDate(now, showLunar)}
        </div>
      </button>
    </div>
  );
}
