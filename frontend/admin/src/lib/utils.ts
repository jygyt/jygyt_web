import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type SemanticTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export const TONE_CLASSES: Record<SemanticTone, string> = {
  success:
    'bg-emerald-100 text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-950 dark:text-emerald-300',
  warning:
    'bg-amber-100 text-amber-700 ring-1 ring-amber-500/30 dark:bg-amber-950 dark:text-amber-300',
  error:
    'bg-red-100 text-red-700 ring-1 ring-red-500/30 dark:bg-red-950 dark:text-red-300',
  info: 'bg-sky-100 text-sky-700 ring-1 ring-sky-500/30 dark:bg-sky-950 dark:text-sky-300',
  neutral:
    'bg-zinc-100 text-zinc-700 ring-1 ring-zinc-500/30 dark:bg-zinc-800 dark:text-zinc-300',
};

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '—';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
