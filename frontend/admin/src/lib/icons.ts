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

export const LUCIDE_ICON_MAP: Record<string, LucideIcon> = {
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

export const LUCIDE_ICON_NAMES = Object.keys(LUCIDE_ICON_MAP);

export function resolveLucideIcon(name: string): LucideIcon {
  return LUCIDE_ICON_MAP[name] ?? Compass;
}
