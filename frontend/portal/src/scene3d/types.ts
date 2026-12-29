import * as THREE from 'three';

export type StudioZone =
  | 'monitor'
  | 'laptop'
  | 'bookshelf'
  | 'phone'
  | 'frame'
  | 'card'
  | 'window'
  | 'speaker'
  | 'keyboard'
  | 'cat';

export type PanelZone = Exclude<StudioZone, 'window' | 'speaker' | 'cat'>;

export type TimeMode = 'auto' | 'day' | 'sunset' | 'night';
export type TimePhase = 'day' | 'sunset' | 'night';
export type WeatherKind = 'clear' | 'rain' | 'snow';
export type QualityTier = 'high' | 'low';

export interface ZoneCameraFocus {
  target: [number, number, number];
  azimuth: number;
  zoom: number;
}

export interface ZoneDefinition {
  id: StudioZone;
  label: string;
  hint: string;
  tooltipAnchor: [number, number, number];
  focus: ZoneCameraFocus;
}

export interface HoverInfo {
  zone: StudioZone;
  label: string;
  hint: string;
  x: number;
  y: number;
}

export interface StudioLiveData {
  siteTitle: string;
  sitesCount: number;
  softwareCount: number;
  totalDownloads: number;
  featuredTitles: string[];
  softwareNames: string[];
}

export interface StudioCallbacks {
  onSelectZone: (zone: StudioZone) => void;
  onHoverChange: (hover: HoverInfo | null) => void;
  onPhaseChange?: (phase: TimePhase) => void;
}

export interface ZoneGroupRegistry {
  groups: Map<StudioZone, THREE.Group>;
  interactiveMeshes: THREE.Object3D[];
}

export const STUDIO_ZONES: Record<StudioZone, ZoneDefinition> = {
  monitor: {
    id: 'monitor',
    label: '双屏显示器',
    hint: '查看我的作品集',
    tooltipAnchor: [-1.15, 3.62, -2.35],
    focus: { target: [-1.15, 2.55, -2.2], azimuth: 0.56, zoom: 1.56 },
  },
  laptop: {
    id: 'laptop',
    label: '笔记本电脑',
    hint: '软件发布与下载',
    tooltipAnchor: [2.35, 2.1, -0.15],
    focus: { target: [2.25, 1.35, 0.05], azimuth: 0.86, zoom: 1.65 },
  },
  bookshelf: {
    id: 'bookshelf',
    label: '精选书架',
    hint: '按分类浏览资源导航',
    tooltipAnchor: [2.86, 4.18, -2.35],
    focus: { target: [2.7, 2.25, -2.3], azimuth: 0.52, zoom: 1.5 },
  },
  phone: {
    id: 'phone',
    label: '桌面手机',
    hint: '查看我的移动 App',
    tooltipAnchor: [0.36, 2.26, -1.62],
    focus: { target: [0.3, 1.82, -1.65], azimuth: 0.62, zoom: 1.8 },
  },
  frame: {
    id: 'frame',
    label: '画框与贡献墙',
    hint: '个人介绍与站点概览',
    tooltipAnchor: [-0.3, 4.9, -2.95],
    focus: { target: [-0.35, 3.95, -2.8], azimuth: 0.56, zoom: 1.6 },
  },
  card: {
    id: 'card',
    label: '桌面名片',
    hint: '关于我与联系方式',
    tooltipAnchor: [-2.26, 2.08, -1.35],
    focus: { target: [-2.15, 1.72, -1.42], azimuth: 0.72, zoom: 1.82 },
  },
  window: {
    id: 'window',
    label: '工作室窗户',
    hint: '切换昼夜与天气效果',
    tooltipAnchor: [-3.52, 4.55, 1.25],
    focus: { target: [-3.1, 2.95, 1.15], azimuth: 1.02, zoom: 1.48 },
  },
  speaker: {
    id: 'speaker',
    label: '复古小音响',
    hint: '开关治愈环境音效',
    tooltipAnchor: [0.88, 2.34, -1.78],
    focus: { target: [0.82, 1.88, -1.8], azimuth: 0.65, zoom: 1.78 },
  },
  keyboard: {
    id: 'keyboard',
    label: '机械键盘',
    hint: '唤起全站聚合搜索',
    tooltipAnchor: [-0.96, 2.15, -1.46],
    focus: { target: [-0.95, 1.78, -1.55], azimuth: 0.64, zoom: 1.75 },
  },
  cat: {
    id: 'cat',
    label: '打盹的小猫',
    hint: '点击轻轻抚摸它',
    tooltipAnchor: [0.68, 1.38, 1.98],
    focus: { target: [0.65, 0.75, 1.85], azimuth: 0.76, zoom: 1.62 },
  },
};

export function resolveTimePhase(mode: TimeMode, date = new Date()): TimePhase {
  if (mode !== 'auto') return mode;
  const h = date.getHours();
  if (h >= 6 && h < 17) return 'day';
  if (h >= 17 && h < 20) return 'sunset';
  return 'night';
}
