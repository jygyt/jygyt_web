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
  onLoadError?: () => void;
  onLoadProgress?: (ratio: number) => void;
}

export interface ZoneGroupRegistry {
  groups: Map<StudioZone, THREE.Group>;
  interactiveMeshes: THREE.Object3D[];
}

// 1:1 Floating callout pins mapped to exact Blender->Three.js (X, Z, -Y) anchor positions
export const STUDIO_CALLOUT_PINS: CalloutPinSpec[] = [
  {
    id: 'monitor',
    label: '我的作品',
    icon: 'code',
    anchor3d: [-1.218, 1.39, -0.78],
    offsetPx: [-69, -129],
  },
  {
    id: 'laptop',
    label: '软件下载',
    icon: 'download',
    anchor3d: [-0.259, 1.939, -1.41],
    offsetPx: [80, -86],
  },
  {
    id: 'bookshelf',
    label: '资源导航',
    icon: 'compass',
    anchor3d: [2.139, 1.716, -1.6],
    offsetPx: [104, -118],
  },
];

export const STUDIO_ZONES: Record<StudioZone, ZoneDefinition> = {
  monitor: {
    id: 'monitor',
    label: '双屏显示器',
    hint: '查看我的作品集',
    tooltipAnchor: [-0.23, 1.82, -1.38],
    focus: { target: [-0.65, 1.34, -0.76], azimuth: 0.36, zoom: 1.65 },
  },
  laptop: {
    id: 'laptop',
    label: '软件收纳盒 & 主机',
    hint: '软件发布与下载中心',
    tooltipAnchor: [0.10, 2.38, -1.56],
    focus: { target: [-0.39, 1.96, -1.55], azimuth: 0.38, zoom: 1.75 },
  },
  bookshelf: {
    id: 'bookshelf',
    label: '嵌入式木书架',
    hint: '按分类浏览资源导航',
    tooltipAnchor: [1.82, 2.28, -1.36],
    focus: { target: [1.76, 1.45, -1.38], azimuth: 0.34, zoom: 1.62 },
  },
  phone: {
    id: 'phone',
    label: '发光代码盒 / 移动应用',
    hint: '查看我的移动 App',
    tooltipAnchor: [1.86, 1.48, -1.25],
    focus: { target: [1.82, 1.24, -1.32], azimuth: 0.36, zoom: 1.9 },
  },
  frame: {
    id: 'frame',
    label: '山景挂画',
    hint: '个人介绍与工作室档案',
    tooltipAnchor: [0.86, 2.28, -1.74],
    focus: { target: [0.84, 1.82, -1.68], azimuth: 0.34, zoom: 1.85 },
  },
  card: {
    id: 'card',
    label: '桌面藏书与名片',
    hint: '关于我与联系方式',
    tooltipAnchor: [1.08, 1.12, -1.04],
    focus: { target: [1.04, 0.96, -1.06], azimuth: 0.44, zoom: 1.9 },
  },
  window: {
    id: 'window',
    label: '百叶窗',
    hint: '切换昼夜与窗外天气',
    tooltipAnchor: [-2.08, 2.38, 0.0],
    focus: { target: [-1.58, 1.39, -0.24], azimuth: 0.97, zoom: 1.62 },
  },
  speaker: {
    id: 'speaker',
    label: '木架头戴耳机',
    hint: '开关治愈环境音效',
    tooltipAnchor: [-1.92, 1.38, -0.34],
    focus: { target: [-1.42, 1.06, -1.12], azimuth: 0.56, zoom: 1.85 },
  },
  keyboard: {
    id: 'keyboard',
    label: '机械键盘',
    hint: '唤起全站聚合搜索',
    tooltipAnchor: [-0.37, 1.04, -0.53],
    focus: { target: [-0.37, 0.9, -0.53], azimuth: 0.42, zoom: 1.88 },
  },
  cat: {
    id: 'cat',
    label: '熟睡的橘猫',
    hint: '点击轻轻抚摸它',
    tooltipAnchor: [1.16, 0.42, 0.46],
    focus: { target: [1.16, 0.22, 0.46], azimuth: 0.48, zoom: 1.9 },
  },
  dog: {
    id: 'dog',
    label: '白色卷毛小狗',
    hint: '点击摸摸它的小圆头',
    tooltipAnchor: [-0.67, 0.75, 1.45],
    focus: { target: [-0.85, 0.35, 1.36], azimuth: 0.58, zoom: 1.9 },
  },
};

export function resolveTimePhase(mode: TimeMode, date = new Date()): TimePhase {
  if (mode !== 'auto') return mode;
  const h = date.getHours();
  if (h >= 6 && h < 17) return 'day';
  if (h >= 17 && h < 20) return 'sunset';
  return 'night';
}
