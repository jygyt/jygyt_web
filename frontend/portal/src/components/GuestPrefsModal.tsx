import { useEffect } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { toast } from 'sonner';
import { useLocalPrefStore } from '@/stores/useLocalPrefStore';
import type { PortalSettings } from '@/types/portal';
import { WALLPAPER_PRESETS } from './WallpaperLayer';

interface GuestPrefsModalProps {
  open: boolean;
  settings: PortalSettings;
  onClose: () => void;
}

export function GuestPrefsModal({ open, settings, onClose }: GuestPrefsModalProps) {
  const {
    wallpaperOverride,
    blurOverride,
    maskOpacityOverride,
    showSecondsOverride,
    showLunarOverride,
    setWallpaperOverride,
    setBlurOverride,
    setMaskOpacityOverride,
    setShowSecondsOverride,
    setShowLunarOverride,
    resetOverrides,
  } = useLocalPrefStore();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const defaultTheme = settings.default_theme;
  const clockCfg = settings.clock_config;
  const profile = settings.site_profile;

  const activeWallpaper = wallpaperOverride ?? defaultTheme?.wallpaperUrl ?? 'preset:dune';
  const activeBlur = blurOverride ?? defaultTheme?.blur ?? 0;
  const activeMask = maskOpacityOverride ?? defaultTheme?.maskOpacity ?? 0.34;
  const activeSeconds = showSecondsOverride ?? clockCfg?.showSeconds ?? true;
  const activeLunar = showLunarOverride ?? clockCfg?.showLunar ?? true;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="偏好微调与关于"
        className="portal-glass-panel relative z-10 w-full max-w-md rounded-2xl p-6 text-zinc-100 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">偏好微调与关于</h2>
            <p className="mt-0.5 text-xs text-zinc-400">偏好仅保存在当前浏览器，不影响站长默认配置</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          <div>
            <div className="mb-2 text-xs font-medium text-zinc-300">预设壁纸</div>
            <div className="grid grid-cols-3 gap-2">
              {WALLPAPER_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setWallpaperOverride(p.id)}
                  className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    activeWallpaper === p.id
                      ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/50'
                      : 'bg-white/8 text-zinc-300 hover:bg-white/15'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <label className="block">
              <div className="mb-1 flex items-center justify-between text-xs text-zinc-300">
                <span>背景模糊度</span>
                <span className="tabular-nums text-zinc-400">{activeBlur}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={activeBlur}
                onChange={(e) => setBlurOverride(Number(e.target.value))}
                className="w-full accent-emerald-400"
              />
            </label>

            <label className="block">
              <div className="mb-1 flex items-center justify-between text-xs text-zinc-300">
                <span>遮罩透明度</span>
                <span className="tabular-nums text-zinc-400">{Math.round(activeMask * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={70}
                step={2}
                value={Math.round(activeMask * 100)}
                onChange={(e) => setMaskOpacityOverride(Number(e.target.value) / 100)}
                className="w-full accent-emerald-400"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-4 text-xs">
            <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
              <input
                type="checkbox"
                checked={activeSeconds}
                onChange={(e) => setShowSecondsOverride(e.target.checked)}
                className="accent-emerald-400"
              />
              显示秒数
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
              <input
                type="checkbox"
                checked={activeLunar}
                onChange={(e) => setShowLunarOverride(e.target.checked)}
                className="accent-emerald-400"
              />
              显示农历
            </label>
            <button
              type="button"
              onClick={() => {
                resetOverrides();
                toast.success('已恢复站长默认视觉设置');
              }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <RotateCcw className="size-3" />
              恢复默认
            </button>
          </div>

          {profile && (
            <div className="border-t border-white/10 pt-4 text-xs text-zinc-400">
              <p className="font-medium text-zinc-200">{profile.title}</p>
              {profile.subtitle && <p className="mt-1">{profile.subtitle}</p>}
              {profile.intro && (
                <p className="mt-1.5 whitespace-pre-line leading-relaxed text-zinc-300">
                  {profile.intro}
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-3">
                {profile.github && (
                  <a
                    href={profile.github}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-300 hover:underline"
                  >
                    GitHub
                  </a>
                )}
                {profile.email && (
                  <a href={`mailto:${profile.email}`} className="text-emerald-300 hover:underline">
                    {profile.email}
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
