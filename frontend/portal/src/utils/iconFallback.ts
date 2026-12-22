import {
  Activity,
  BookMarked,
  BookOpen,
  Code2,
  Compass,
  Cpu,
  Database,
  FileText,
  Folder,
  Globe,
  Layers,
  LayoutGrid,
  Package,
  Palette,
  PenTool,
  Rocket,
  Server,
  Shapes,
  Shield,
  Sparkles,
  Terminal,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

const ICON_MAP: Record<string, LucideIcon> = {
  Activity,
  BookMarked,
  BookOpen,
  Code2,
  Compass,
  Cpu,
  Database,
  FileText,
  Folder,
  Globe,
  Layers,
  LayoutGrid,
  Package,
  Palette,
  PenTool,
  Rocket,
  Server,
  Shapes,
  Shield,
  Sparkles,
  Terminal,
  Wrench,
};

export function resolveLucideIcon(name: string): LucideIcon {
  return ICON_MAP[name] ?? Compass;
}

const FALLBACK_TONES = [
  '#059669',
  '#0284c7',
  '#4f46e5',
  '#7c3aed',
  '#0d9488',
  '#d97706',
  '#2563eb',
  '#3f3f46',
];

export function pickFallbackColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_TONES[hash % FALLBACK_TONES.length];
}
