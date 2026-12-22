export interface SiteProfileSetting {
  title: string;
  subtitle: string;
  icp: string;
  email: string;
  github: string;
  footerNote: string;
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

export interface PortalSettings {
  site_profile?: SiteProfileSetting;
  default_theme?: DefaultThemeSetting;
  clock_config?: ClockConfigSetting;
  search_config?: SearchConfigSetting;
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
