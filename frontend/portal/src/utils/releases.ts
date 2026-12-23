import type { SoftwareRelease, SoftwareApp } from '@/types/portal';

export const PLATFORM_LABELS: Record<SoftwareRelease['platform'], string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  android: 'Android',
  ios: 'iOS',
  all: '全平台',
};

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '外链大小未知';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function detectUserPlatform(): SoftwareRelease['platform'] | null {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('android')) return 'android';
  if (ua.includes('iphone') || ua.includes('ipad') || (ua.includes('macintosh') && navigator.maxTouchPoints > 1)) return 'ios';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos';
  if (ua.includes('linux')) return 'linux';
  if (ua.includes('windows')) return 'windows';
  return null;
}

export function pickRecommendedRelease(app: SoftwareApp, platform?: string): SoftwareRelease | null {
  if (!app.releases || app.releases.length === 0) return null;
  const userOs = platform ?? detectUserPlatform();
  const native = app.releases.filter((r) => r.platform === userOs);
  const candidates = native.length ? native : app.releases.filter((r) => r.platform === 'all');
  // Let visitors choose when the browser cannot distinguish CPU architectures.
  if (new Set(candidates.map((r) => r.arch.toLowerCase())).size > 1) return null;
  return candidates.find((r) => r.isLatest) ?? candidates[0] ?? null;
}
