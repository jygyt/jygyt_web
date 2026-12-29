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
  | 'cat'
  | 'dog';

export type PanelZone = Exclude<StudioZone, 'window' | 'speaker' | 'cat' | 'dog'>;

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

export interface CalloutPinSpec {
  id: PanelZone;
  label: string;
  icon: 'code' | 'download' | 'compass';
  anchor3d: [number, number, number];
  offsetPx: [number, number];
}

export interface ProjectedCallout {
  id: PanelZone;
  label: string;
  icon: 'code' | 'download' | 'compass';
  anchorX: number;
  anchorY: number;
  pillX: number;
  pillY: number;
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
  onCalloutsUpdate?: (callouts: ProjectedCallout[]) => void;
  onPhaseChange?: (phase: TimePhase) => void;
}

export interface ZoneGroupRegistry {
  groups: Map<StudioZone, THREE.Group>;
  interactiveMeshes: THREE.Object3D[];
}

// Primary signature floating callout pins matching the studio design mockup
export const STUDIO_CALLOUT_PINS: CalloutPinSpec[] = [
  {
    id: 'monitor',
    label: '我的作品',
    icon: 'code',
    anchor3d: [-1.42, 2.74, -2.26],
    offsetPx: [-54, -96],
  },
  {
    id: 'laptop',
    label: '软件下载',
    icon: 'download',
    anchor3d: [0.36, 3.84, -2.74],
    offsetPx: [34, -84],
  },
  {
    id: 'bookshelf',
    label: '资源导航',
    icon: 'compass',
    anchor3d: [3.12, 3.04, -2.42],
    offsetPx: [56, -86],
  },
];

export const STUDIO_ZONES: Record<StudioZone, ZoneDefinition> = {
  monitor: {
    id: 'monitor',
    label: '双屏显示器',
    hint: '查看我的作品集',
    tooltipAnchor: [-0.85, 3.45, -2.35],
    focus: { target: [-0.72, 2.52, -2.2], azimuth: 0.62, zoom: 1.56 },
  },
  laptop: {
    id: 'laptop',
    label: '软件收纳盒 & 主机',
    hint: '软件发布与下载中心',
    tooltipAnchor: [0.34, 4.35, -2.72],
    focus: { target: [0.25, 3.55, -2.55], azimuth: 0.64, zoom: 1.68 },
  },
  bookshelf: {
    id: 'bookshelf',
    label: '嵌入式木书架',
    hint: '按分类浏览资源导航',
    tooltipAnchor: [3.15, 4.15, -2.32],
    focus: { target: [2.98, 2.38, -2.35], azimuth: 0.56, zoom: 1.52 },
  },
  phone: {
    id: 'phone',
    label: '发光代码盒 / 移动应用',
    hint: '查看我的移动 App',
    tooltipAnchor: [3.18, 2.52, -2.22],
    focus: { target: [3.05, 2.08, -2.25], azimuth: 0.58, zoom: 1.8 },
  },
  frame: {
    id: 'frame',
    label: '山景挂画',
    hint: '个人介绍与工作室档案',
    tooltipAnchor: [1.58, 4.28, -2.95],
    focus: { target: [1.55, 3.32, -2.75], azimuth: 0.62, zoom: 1.72 },
  },
  card: {
    id: 'card',
    label: '桌面藏书与名片',
    hint: '关于我与联系方式',
    tooltipAnchor: [1.58, 2.26, -1.78],
    focus: { target: [1.45, 1.82, -1.85], azimuth: 0.68, zoom: 1.82 },
  },
  window: {
    id: 'window',
    label: '百叶窗',
    hint: '切换昼夜与窗外天气',
    tooltipAnchor: [-3.62, 4.38, 0.52],
    focus: { target: [-3.05, 2.85, 0.45], azimuth: 0.98, zoom: 1.5 },
  },
  speaker: {
    id: 'speaker',
    label: '木架头戴耳机',
    hint: '开关治愈环境音效',
    tooltipAnchor: [-2.76, 2.52, -1.82],
    focus: { target: [-2.6, 2.0, -1.85], azimuth: 0.78, zoom: 1.78 },
  },
  keyboard: {
    id: 'keyboard',
    label: '机械键盘',
    hint: '唤起全站聚合搜索',
    tooltipAnchor: [-0.52, 2.08, -1.62],
    focus: { target: [-0.52, 1.78, -1.68], azimuth: 0.66, zoom: 1.76 },
  },
  cat: {
    id: 'cat',
    label: '熟睡的橘猫',
    hint: '点击轻轻抚摸它',
    tooltipAnchor: [-0.22, 1.05, 1.56],
    focus: { target: [-0.22, 0.58, 1.52], azimuth: 0.58, zoom: 1.72 },
  },
  dog: {
    id: 'dog',
    label: '毛茸茸的比熊犬',
    hint: '点击摸摸它的小圆头',
    tooltipAnchor: [1.05, 1.25, 1.62],
    focus: { target: [1.02, 0.72, 1.56], azimuth: 0.42, zoom: 1.76 },
  },
};

export function resolveTimePhase(mode: TimeMode, date = new Date()): TimePhase {
  if (mode !== 'auto') return mode;
  const h = date.getHours();
  if (h >= 6 && h < 17) return 'day';
  if (h >= 17 && h < 20) return 'sunset';
  return 'night';
}
