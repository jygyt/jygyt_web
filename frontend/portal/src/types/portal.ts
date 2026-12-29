export interface SiteProfileSetting {
  title: string;
  subtitle: string;
  icp: string;
  email: string;
  github: string;
  footerNote: string;
  keywords?: string;
  favicon?: string;
  shareImage?: string;
  layout?: string;
  modules?: string;
  intro?: string;
}

export interface DefaultThemeSetting {
  wallpaperUrl: string;
  blur: number;
  maskOpacity: number;
  columns: number;
  iconSize: number;
  iconRadius: number;
  sidebarAutoHide: boolean;
}

export interface ClockConfigSetting {
  visible: boolean;
  is24Hour: boolean;
  showSeconds: boolean;
  showLunar: boolean;
}

export interface SearchConfigSetting {
  defaultEngine: string;
  enableSuggest: boolean;
  enableLocalFilter: boolean;
  openInNewTab: boolean;
}

export interface Studio3DSetting {
  enabled: boolean;
  defaultMode: '2d' | '3d';
  timeMode: 'auto' | 'day' | 'sunset' | 'night';
  weather: 'clear' | 'rain' | 'snow';
  enableAudio: boolean;
  enableCat: boolean;
  tagline?: string;
  catName?: string;
}

export interface PortalSettings {
  site_profile?: SiteProfileSetting;
  default_theme?: DefaultThemeSetting;
  clock_config?: ClockConfigSetting;
  search_config?: SearchConfigSetting;
  studio_3d?: Studio3DSetting;
}

export interface NavGroup {
  id: number;
  name: string;
  icon: string;
  sortOrder: number;
  isVisible: boolean;
}

export interface NavSite {
  id: number;
  groupId: number;
  title: string;
  description: string;
  url: string;
  intranetUrl: string | null;
  repoUrl: string | null;
  iconType: 'image' | 'text' | 'lucide';
  iconValue: string;
  iconBg: string;
  cardSize: '1x1' | '2x1' | '2x2';
  openMode: 'new_tab' | 'current' | 'iframe';
  tags: string[];
  isFeatured: boolean;
  enableHealthCheck: boolean;
  healthStatus: 'up' | 'down' | 'unknown';
  latencyMs: number | null;
  lastCheckedAt: string | null;
  sortOrder: number;
  isVisible: boolean;
}

export interface SoftwareRelease {
  id: number;
  appId: number;
  version: string;
  versionCode?: number | null;
  channel?: 'stable' | 'beta';
  platform: 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'all';
  arch: string;
  sourceType: 'local' | 'external';
  fileName: string;
  fileSize: number;
  sha256: string;
  changelog: string;
  downloadCount: number;
  isLatest: boolean;
  isVisible: boolean;
  createdAt: string;
}

export interface SoftwareApp {
  showcase?: { screenshots?: string[]; requirements?: string; instructions?: string; faq?: string };
  id: number;
  slug: string;
  name: string;
  summary: string;
  description: string;
  iconType: 'image' | 'text' | 'lucide';
  iconValue: string;
  iconBg: string;
  homepageUrl: string | null;
  repoUrl: string | null;
  tags: string[];
  totalDownloads: number;
  sortOrder: number;
  isFeatured: boolean;
  isVisible: boolean;
  releases: SoftwareRelease[];
}

export interface BootstrapData {
  settings: PortalSettings;
  groups: NavGroup[];
  sites: NavSite[];
}

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}
