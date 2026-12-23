import { useEffect, useState } from 'react';

interface WallpaperLayerProps {
  wallpaperUrl: string;
  blur: number;
  maskOpacity: number;
}

export const WALLPAPER_PRESETS = [
  { id: 'preset:dune', label: '静谧沙丘' },
  { id: 'preset:alpine', label: '暮色山脊' },
  { id: 'preset:obsidian', label: '深空微格' },
] as const;

export function WallpaperLayer({ wallpaperUrl, blur, maskOpacity }: WallpaperLayerProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [wallpaperUrl]);

  const effectivePreset =
    wallpaperUrl.startsWith('preset:') || imgFailed || !wallpaperUrl
      ? wallpaperUrl.startsWith('preset:')
        ? wallpaperUrl
        : 'preset:dune'
      : null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-zinc-950">
      {effectivePreset === 'preset:dune' && (
        <svg
          className="h-full w-full scale-105 object-cover"
          style={{ filter: blur > 0 ? `blur(${blur}px)` : undefined }}
          viewBox="0 0 1920 1080"
          preserveAspectRatio="xMidYMid slice"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="sky-dune" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#090d16" />
              <stop offset="48%" stopColor="#141e30" />
              <stop offset="100%" stopColor="#1c2433" />
            </linearGradient>
            <linearGradient id="ridge-1" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#262e3d" />
              <stop offset="100%" stopColor="#121722" />
            </linearGradient>
            <linearGradient id="ridge-2" x1="0" y1="0" x2="1" y2="0.8">
              <stop offset="0%" stopColor="#1b2230" />
              <stop offset="55%" stopColor="#2f3644" />
              <stop offset="100%" stopColor="#0d111a" />
            </linearGradient>
            <linearGradient id="ridge-3" x1="0.2" y1="0" x2="0.8" y2="1">
              <stop offset="0%" stopColor="#161b26" />
              <stop offset="100%" stopColor="#080a0f" />
            </linearGradient>
          </defs>
          <rect width="1920" height="1080" fill="url(#sky-dune)" />
          <g fill="#e4e4e7" opacity="0.25">
            <circle cx="240" cy="140" r="1.2" />
            <circle cx="480" cy="210" r="1" />
            <circle cx="740" cy="110" r="1.5" />
            <circle cx="1120" cy="160" r="1" />
            <circle cx="1440" cy="95" r="1.3" />
            <circle cx="1680" cy="190" r="1.1" />
            <circle cx="1320" cy="240" r="0.9" />
            <circle cx="910" cy="180" r="1" />
          </g>
          <path d="M0 640 Q420 470 860 560 T1920 510 L1920 1080 L0 1080 Z" fill="url(#ridge-1)" />
          <path d="M0 760 Q540 530 1060 660 T1920 620 L1920 1080 L0 1080 Z" fill="url(#ridge-2)" />
          <path d="M0 890 Q620 710 1240 820 T1920 760 L1920 1080 L0 1080 Z" fill="url(#ridge-3)" />
        </svg>
      )}

      {effectivePreset === 'preset:alpine' && (
        <svg
          className="h-full w-full scale-105 object-cover"
          style={{ filter: blur > 0 ? `blur(${blur}px)` : undefined }}
          viewBox="0 0 1920 1080"
          preserveAspectRatio="xMidYMid slice"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="sky-alpine" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#09090b" />
              <stop offset="55%" stopColor="#122126" />
              <stop offset="100%" stopColor="#18181b" />
            </linearGradient>
          </defs>
          <rect width="1920" height="1080" fill="url(#sky-alpine)" />
          <polygon points="0,780 340,520 680,710 1090,460 1520,690 1920,510 1920,1080 0,1080" fill="#182228" />
          <polygon points="0,880 480,630 920,810 1380,590 1920,780 1920,1080 0,1080" fill="#11161b" />
          <polygon points="0,960 640,780 1240,910 1920,820 1920,1080 0,1080" fill="#090b0e" />
        </svg>
      )}

      {effectivePreset === 'preset:obsidian' && (
        <div
          className="h-full w-full bg-zinc-950"
          style={{
            backgroundImage:
              'radial-gradient(circle at 50% 0%, oklch(0.32 0.04 162 / 0.25), transparent 55%), radial-gradient(oklch(1 0 0 / 0.06) 1px, transparent 1px)',
            backgroundSize: '100% 100%, 28px 28px',
            filter: blur > 0 ? `blur(${blur}px)` : undefined,
          }}
        />
      )}

      {!effectivePreset && (
        <img
          src={wallpaperUrl}
          alt=""
          onError={() => setImgFailed(true)}
          className="h-full w-full scale-105 object-cover transition-opacity duration-300"
          style={{ filter: blur > 0 ? `blur(${blur}px)` : undefined }}
        />
      )}

      <div
        className="absolute inset-0 transition-colors duration-200"
        style={{ backgroundColor: `rgba(0, 0, 0, ${Math.min(Math.max(maskOpacity, 0), 0.78)})` }}
      />
    </div>
  );
}
