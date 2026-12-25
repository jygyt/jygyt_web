import { queryClient } from './queryClient';

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export interface UserProfile {
  id: number;
  username: string;
  nickname: string;
  roles: string[];
}

export interface NavGroup {
  id: number;
  name: string;
  icon: string;
  sortOrder: number;
  isVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminGroupItem extends NavGroup {
  siteCount: number;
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
  createdAt: string;
  updatedAt: string;
}

export interface NavSnapshotSummary {
  id: number;
  summary: string;
  operatorId: number | null;
  groupCount: number;
  siteCount: number;
  createdAt: string;
}

export interface DashboardStats {
  totalSites: number;
  visibleSites: number;
  featuredSites: number;
  totalGroups: number;
  totalSoftware?: number;
  healthUp: number;
  healthDown: number;
  healthUnknown: number;
  unhealthySites: NavSite[];
  recentSnapshots: NavSnapshotSummary[];
}

export interface MediaFileItem {
  path: string;
  filename: string;
  category: string;
  sizeBytes: number;
  inUse: boolean;
  canBatchCleanup: boolean;
  modifiedAt: string | null;
}

export interface SessionInfo {
  sessionId: string;
  tokenMasked: string;
  isCurrent: boolean;
  timeoutSecs: number;
}

export interface FetchedMeta {
  title: string;
  description: string;
  iconPath: string | null;
}

export interface SoftwareRelease {
  id: number;
  appId: number;
  version: string;
  versionCode: number | null;
  channel: 'stable' | 'beta';
  platform: 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'all';
  arch: string;
  sourceType: 'local' | 'external';
  filePath: string;
  fileName: string;
  fileSize: number;
  sha256: string;
  changelog: string;
  downloadCount: number;
  isLatest: boolean;
  updateEnabled: boolean;
  forceUpdate: boolean;
  minSupportedCode: number | null;
  isVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SoftwareApp {
  showcase?: { screenshots?: string[]; requirements?: string; instructions?: string; faq?: string };
  id: number;
  slug: string;
  name: string;
  packageName: string | null;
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
  createdAt: string;
  updatedAt: string;
  releases: SoftwareRelease[];
}

export interface CheckUpdateResult {
  hasUpdate: boolean;
  forceUpdate: boolean;
  channel: 'stable' | 'beta';
  latestVersion: string | null;
  versionCode: number | null;
  minSupportedCode: number | null;
  platform: string | null;
  arch: string | null;
  releaseId: number | null;
  fileName: string | null;
  fileSize: number | null;
  sha256: string | null;
  changelog: string | null;
  downloadPath: string | null;
  publishedAt: string | null;
}

export interface PublishTokenInfo {
  id: number;
  name: string;
  appId: number | null;
  appName: string | null;
  tokenPrefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  isRevoked: boolean;
  createdAt: string;
}

export interface CreatedPublishToken extends PublishTokenInfo {
  token: string;
}

export type SettingsMap = Record<string, Record<string, unknown>>;

export class ApiError extends Error {
  status: number;
  code: number;

  constructor(status: number, code: number, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function redirectToLogin() {
  queryClient.setQueryData(['auth-me'], null);
  if (!window.location.pathname.endsWith('/login')) {
    const current = `${window.location.pathname}${window.location.search}`;
    window.location.assign(`/admin/login?redirect=${encodeURIComponent(current)}`);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData;
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    redirectToLogin();
    throw new ApiError(401, 40101, '登录已过期，请重新登录');
  }

  let json: ApiResponse<T> | null = null;
  try {
    json = (await res.json()) as ApiResponse<T>;
  } catch {
    throw new ApiError(res.status, res.status, `请求失败 (${res.status})`);
  }

  if (!res.ok || json.code !== 0) {
    throw new ApiError(res.status, json.code, json.message || `请求失败 (${res.status})`);
  }
  return json.data;
}

export const adminApi = {
  // Auth
  login: async (username: string, password: string) => {
    const res = await request<{ user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    queryClient.setQueryData(['auth-me'], res.user);
    return res;
  },
  logout: async () => {
    try {
      return await request<boolean>('/api/auth/logout', { method: 'POST' });
    } finally {
      queryClient.setQueryData(['auth-me'], null);
    }
  },
  me: async (): Promise<UserProfile | null> => {
    const res = await fetch('/api/auth/me', { credentials: 'include' });
    if (res.status === 401 || !res.ok) return null;
    const json = (await res.json()) as ApiResponse<UserProfile>;
    return json.code === 0 ? json.data : null;
  },
  meCached: (): Promise<UserProfile | null> =>
    queryClient.fetchQuery({
      queryKey: ['auth-me'],
      queryFn: () => adminApi.me(),
      staleTime: 60_000,
    }),
  changePassword: async (oldPassword: string, newPassword: string) => {
    const ok = await request<boolean>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify({ oldPassword, newPassword }),
    });
    queryClient.setQueryData(['auth-me'], null);
    return ok;
  },

  // Dashboard
  activity: () =>
    request<{
      views: number[];
      sites: { title: string; hits: number; kind: string }[];
      downloads: { title: string; hits: number }[];
    }>('/api/admin/activity'),
  getDashboardStats: () => request<DashboardStats>('/api/admin/dashboard/stats'),

  // Groups
  listGroups: () => request<AdminGroupItem[]>('/api/admin/groups'),
  createGroup: (body: { name: string; icon: string; isVisible: boolean }) =>
    request<NavGroup>('/api/admin/groups', { method: 'POST', body: JSON.stringify(body) }),
  updateGroup: (id: number, body: { name: string; icon: string; isVisible: boolean }) =>
    request<NavGroup>(`/api/admin/groups/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteGroup: (id: number) => request<boolean>(`/api/admin/groups/${id}`, { method: 'DELETE' }),
  reorderGroups: (ids: number[]) =>
    request<boolean>('/api/admin/groups/reorder', {
      method: 'PUT',
      body: JSON.stringify({ ids }),
    }),

  // Sites
  listSites: (params?: { groupId?: number; q?: string }) => {
    const sp = new URLSearchParams();
    if (params?.groupId) sp.set('groupId', String(params.groupId));
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString();
    return request<NavSite[]>(`/api/admin/sites${qs ? `?${qs}` : ''}`);
  },
  createSite: (body: Record<string, unknown>) =>
    request<NavSite>('/api/admin/sites', { method: 'POST', body: JSON.stringify(body) }),
  updateSite: (id: number, body: Record<string, unknown>) =>
    request<NavSite>(`/api/admin/sites/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteSite: (id: number) => request<boolean>(`/api/admin/sites/${id}`, { method: 'DELETE' }),
  batchSites: (body: {
    ids: number[];
    action: 'show' | 'hide' | 'delete' | 'move';
    targetGroupId?: number;
  }) => request<number>('/api/admin/sites/batch', { method: 'POST', body: JSON.stringify(body) }),
  reorderSites: (items: Array<{ id: number; groupId: number; sortOrder: number }>) =>
    request<boolean>('/api/admin/sites/reorder', {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  // Meta & Upload & Media
  fetchMeta: (url: string) =>
    request<FetchedMeta>('/api/admin/fetch-meta', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  uploadFile: (type: 'icon' | 'wallpaper' | 'screenshot', file: File) => {
    const fd = new FormData();
    fd.append('type', type);
    fd.append('file', file);
    return request<{ path: string }>('/api/admin/upload', { method: 'POST', body: fd });
  },
  listMedia: () => request<MediaFileItem[]>('/api/admin/media'),
  deleteMedia: (path: string) =>
    request<boolean>(`/api/admin/media?path=${encodeURIComponent(path)}`, { method: 'DELETE' }),
  cleanupMedia: () => request<number>('/api/admin/media/cleanup', { method: 'POST' }),

  // Settings
  getSettings: () => request<SettingsMap>('/api/admin/settings'),
  updateSettings: (payload: SettingsMap) =>
    request<boolean>('/api/admin/settings', { method: 'PUT', body: JSON.stringify(payload) }),

  // Snapshots & Backup
  listSnapshots: () => request<NavSnapshotSummary[]>('/api/admin/snapshots'),
  restoreSnapshot: (id: number) =>
    request<boolean>(`/api/admin/snapshots/${id}/restore`, { method: 'POST' }),
  exportBackup: () => request<Record<string, unknown>>('/api/admin/backup/export'),
  importBackup: (payload: Record<string, unknown>) =>
    request<boolean>('/api/admin/backup/import', { method: 'POST', body: JSON.stringify(payload) }),

  // Health & Sessions
  runHealthCheck: () => request<number>('/api/admin/health-check/run', { method: 'POST' }),
  listSessions: () => request<SessionInfo[]>('/api/admin/sessions'),
  kickSession: (sessionId: string) =>
    request<boolean>(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    }),

  // Software Apps & Releases
  listSoftware: () => request<SoftwareApp[]>('/api/admin/software'),
  reorderSoftware: (ids: number[]) =>
    request<boolean>('/api/admin/software/reorder', {
      method: 'PUT',
      body: JSON.stringify({ ids }),
    }),
  listSoftwareLinks: (appId: number) => request<string[]>(`/api/admin/software/${appId}/links`),
  deleteSoftwareLink: (appId: number, slug: string) =>
    request<boolean>(`/api/admin/software/${appId}/links/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
    }),
  createSoftwareApp: (body: Record<string, unknown>) =>
    request<SoftwareApp>('/api/admin/software', { method: 'POST', body: JSON.stringify(body) }),
  updateSoftwareApp: (id: number, body: Record<string, unknown>) =>
    request<SoftwareApp>(`/api/admin/software/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteSoftwareApp: (id: number) =>
    request<boolean>(`/api/admin/software/${id}`, { method: 'DELETE' }),
  createExternalRelease: (appId: number, body: Record<string, unknown>) =>
    request<SoftwareRelease>(`/api/admin/software/${appId}/releases/external`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateRelease: (releaseId: number, body: Record<string, unknown>) =>
    request<SoftwareRelease>(`/api/admin/software/releases/${releaseId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteRelease: (releaseId: number) =>
    request<boolean>(`/api/admin/software/releases/${releaseId}`, { method: 'DELETE' }),
  promoteRelease: (
    releaseId: number,
    body?: {
      updateEnabled?: boolean;
      forceUpdate?: boolean;
      minSupportedCode?: number | null;
      clearMinSupportedCode?: boolean;
    },
  ) =>
    request<SoftwareRelease>(`/api/admin/software/releases/${releaseId}/promote`, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),
  checkPublicUpdate: async (
    slug: string,
    params: {
      platform: string;
      versionCode: number;
      arch?: string;
      channel?: 'stable' | 'beta';
    },
  ): Promise<CheckUpdateResult> => {
    const sp = new URLSearchParams();
    sp.set('platform', params.platform);
    sp.set('versionCode', String(params.versionCode));
    if (params.arch && params.arch.trim()) sp.set('arch', params.arch.trim());
    if (params.channel) sp.set('channel', params.channel);

    const res = await fetch(
      `/api/public/software/${encodeURIComponent(slug)}/check-update?${sp.toString()}`,
      { cache: 'no-store' },
    );
    let json: ApiResponse<CheckUpdateResult> | null = null;
    try {
      json = (await res.json()) as ApiResponse<CheckUpdateResult>;
    } catch {
      throw new ApiError(res.status, res.status, `请求失败 (${res.status})`);
    }
    if (!res.ok || json.code !== 0) {
      throw new ApiError(res.status, json.code, json.message || `请求失败 (${res.status})`);
    }
    return json.data;
  },

  // Publish Tokens (CI / Script Releases)
  listPublishTokens: () => request<PublishTokenInfo[]>('/api/admin/publish-tokens'),
  createPublishToken: (body: {
    name: string;
    appId?: number | null;
    expiresInDays?: number | null;
  }) =>
    request<CreatedPublishToken>('/api/admin/publish-tokens', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  revokePublishToken: (id: number) =>
    request<boolean>(`/api/admin/publish-tokens/${id}`, { method: 'DELETE' }),
  uploadSoftwareRelease: (
    appId: number,
    formData: FormData,
    onProgress?: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<SoftwareRelease> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/admin/software/${appId}/releases/upload`);
      xhr.withCredentials = true;

      const handleAbort = () => xhr.abort();
      if (signal) {
        if (signal.aborted) {
          reject(new Error('上传已取消'));
          return;
        }
        signal.addEventListener('abort', handleAbort, { once: true });
      }

      const cleanup = () => {
        if (signal) signal.removeEventListener('abort', handleAbort);
      };

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && onProgress) {
          onProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      };
      xhr.onload = () => {
        cleanup();
        if (xhr.status === 401) {
          redirectToLogin();
          reject(new ApiError(401, 40101, '登录已过期，请重新登录'));
          return;
        }
        try {
          const json = JSON.parse(xhr.responseText) as ApiResponse<SoftwareRelease>;
          if (xhr.status >= 200 && xhr.status < 300 && json.code === 0) {
            resolve(json.data);
          } else {
            reject(new ApiError(xhr.status, json.code ?? xhr.status, json.message || '上传失败'));
          }
        } catch {
          reject(new ApiError(xhr.status, xhr.status, `上传失败 (${xhr.status})`));
        }
      };
      xhr.onabort = () => {
        cleanup();
        reject(new Error('上传已取消'));
      };
      xhr.onerror = () => {
        cleanup();
        reject(new Error('网络错误，上传中断'));
      };
      xhr.send(formData);
    }),
};
