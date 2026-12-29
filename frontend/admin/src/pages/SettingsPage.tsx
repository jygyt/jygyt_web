import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Box,
  ExternalLink,
  KeyRound,
  LogOut,
  Palette,
  Search,
  Shield,
  Sliders,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Input, Textarea } from '@/components/ui/input';
import { Skeleton, ToneBadge } from '@/components/ui/primitives';
import { PublishTokensSection } from '@/features/settings/PublishTokensSection';
import { adminApi, type SettingsMap } from '@/lib/api';
import { settingsRoute } from '@/router';

type SettingsSection = 'profile' | 'theme' | 'clock' | 'studio3d' | 'health' | 'security';

const SECTION_DEFAULTS: SettingsMap = {
  site_profile: {
    title: '个人作品与资源导航站',
    subtitle: '',
    icp: '',
    email: '',
    github: '',
    footerNote: '',
    layout: 'navigation',
    publishIntranet: false,
  },
  default_theme: {
    wallpaperUrl: 'preset:dune',
    blur: 0,
    maskOpacity: 0.34,
    columns: 6,
    iconSize: 58,
    iconRadius: 16,
    sidebarAutoHide: true,
  },
  clock_config: {
    visible: true,
    is24Hour: true,
    showSeconds: true,
    showLunar: true,
  },
  search_config: {
    defaultEngine: 'bing',
    enableSuggest: true,
    enableLocalFilter: true,
    openInNewTab: true,
  },
  health_check: {
    enabled: false,
    intervalSeconds: 300,
    timeoutMs: 4000,
  },
  studio_3d: {
    enabled: true,
    defaultMode: '2d',
    timeMode: 'auto',
    weather: 'clear',
    enableAudio: true,
    enableCat: true,
    tagline: 'PERSONAL STUDIO',
    catName: '橘子',
  },
};

function parseNum(raw: string, fallback: number): number {
  if (raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function formatSessionRemaining(secs: number): string {
  if (secs === -2) return '已过期';
  if (secs <= 0) return '长期';
  if (secs < 3600) return `${Math.max(1, Math.round(secs / 60))} 分钟`;
  return `${Math.round(secs / 3600)} 小时`;
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const routeSearch = settingsRoute.useSearch();
  const dirtyKeysRef = useRef<Set<string>>(new Set());
  const faviconFileRef = useRef<HTMLInputElement>(null);
  const shareImgFileRef = useRef<HTMLInputElement>(null);
  const wallpaperFileRef = useRef<HTMLInputElement>(null);

  const [section, setSection] = useState<SettingsSection>(() => routeSearch.section ?? 'profile');

  useEffect(() => {
    if (routeSearch.section) {
      setSection(routeSearch.section);
    }
  }, [routeSearch.section]);
  const [draft, setDraft] = useState<SettingsMap>({});
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const { data: settings, isLoading } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: adminApi.getSettings,
  });

  const { data: sessions = [], refetch: refetchSessions } = useQuery({
    queryKey: ['admin-sessions'],
    queryFn: adminApi.listSessions,
    enabled: section === 'security',
  });

  // Only sync clean setting groups so background refetches never wipe unsaved edits
  useEffect(() => {
    if (!settings) return;
    setDraft((prev) => {
      const next: SettingsMap = { ...prev };
      for (const [key, val] of Object.entries(settings)) {
        if (!dirtyKeysRef.current.has(key)) {
          next[key] = val;
        }
      }
      return next;
    });
  }, [settings]);

  const saveMut = useMutation({
    mutationFn: async (partial: SettingsMap) => {
      await adminApi.updateSettings(partial);
      return Object.keys(partial);
    },
    onSuccess: (savedKeys) => {
      for (const k of savedKeys) {
        dirtyKeysRef.current.delete(k);
      }
      toast.success('站点设置已保存并同步到前台');
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-snapshots'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const pwdMut = useMutation({
    mutationFn: () => adminApi.changePassword(oldPassword, newPassword),
    onSuccess: () => {
      toast.success('密码修改成功，请使用新密码重新登录');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      window.location.assign('/admin/login');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const kickMut = useMutation({
    mutationFn: adminApi.kickSession,
    onSuccess: () => {
      toast.success('已强制下线该会话');
      void refetchSessions();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateGroupField = (groupKey: string, field: string, value: unknown) => {
    dirtyKeysRef.current.add(groupKey);
    setDraft((prev) => ({
      ...prev,
      [groupKey]: {
        ...(prev[groupKey] ?? {}),
        [field]: value,
      },
    }));
  };

  const handleUploadSettingAsset = async (
    groupKey: string,
    field: string,
    type: 'icon' | 'wallpaper',
    file: File,
  ) => {
    setUploadingField(`${groupKey}.${field}`);
    try {
      const res = await adminApi.uploadFile(type, file);
      updateGroupField(groupKey, field, res.path);
      toast.success('图片已上传，点击下方保存即可生效');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '上传失败');
    } finally {
      setUploadingField(null);
    }
  };

  const saveKeys = (keys: string[]) => {
    const partial: SettingsMap = {};
    for (const key of keys) {
      partial[key] = {
        ...(SECTION_DEFAULTS[key] ?? {}),
        ...(draft[key] ?? {}),
      };
    }
    if (Object.keys(partial).length === 0) return;
    saveMut.mutate(partial);
  };

  const profile = (draft.site_profile ?? {}) as Record<string, unknown>;
  const theme = (draft.default_theme ?? {}) as Record<string, unknown>;
  const clock = (draft.clock_config ?? {}) as Record<string, boolean>;
  const search = (draft.search_config ?? {}) as Record<string, unknown>;
  const studio3d = (draft.studio_3d ?? {}) as Record<string, unknown>;
  const health = (draft.health_check ?? {}) as Record<string, unknown>;

  const newPwdChars = [...newPassword].length;
  const pwdMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const canSubmitPwd =
    !pwdMut.isPending &&
    oldPassword.length > 0 &&
    newPwdChars >= 8 &&
    newPwdChars <= 128 &&
    newPassword === confirmPassword;

  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight leading-tight">系统设置</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          配置站点对外元信息、默认壁纸与布局参数、定时在线探活以及管理员安全会话。
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-[200px_minmax(0,1fr)]">
        <nav className="flex flex-row gap-1 overflow-x-auto md:flex-col">
          {(
            [
              ['profile', '站点信息', Sliders],
              ['theme', '默认主题', Palette],
              ['clock', '时钟与搜索', Search],
              ['studio3d', '3D 工作室', Box],
              ['health', '定时探活', Activity],
              ['security', '安全与会话', Shield],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`flex items-center gap-2 rounded-md border-l-2 px-3 py-2 text-left text-sm whitespace-nowrap transition-colors ${
                section === key
                  ? 'border-primary bg-muted/70 font-medium text-foreground'
                  : 'border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground'
              }`}
            >
              <Icon className="size-4 shrink-0" />
              {label}
            </button>
          ))}
        </nav>

        <div className="rounded-lg border border-border bg-card p-6">
          {section === 'profile' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveKeys(['site_profile']);
              }}
              className="space-y-5"
            >
              <h2 className="text-base font-semibold">站点基本信息与首页布局</h2>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">网站标题</label>
                  <Input
                    maxLength={128}
                    value={String(profile.title ?? '')}
                    onChange={(e) => updateGroupField('site_profile', 'title', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">副标题 / 简介</label>
                  <Input
                    maxLength={255}
                    value={String(profile.subtitle ?? '')}
                    onChange={(e) => updateGroupField('site_profile', 'subtitle', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">个人介绍</label>
                  <Textarea
                    rows={3}
                    maxLength={4000}
                    placeholder="用于“作品展示 / 自定义”首页布局与关于弹窗中展示"
                    value={String(profile.intro ?? '')}
                    onChange={(e) => updateGroupField('site_profile', 'intro', e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">ICP 备案号</label>
                    <Input
                      maxLength={128}
                      placeholder="例如：苏ICP备2026xxxxxx号"
                      value={String(profile.icp ?? '')}
                      onChange={(e) => updateGroupField('site_profile', 'icp', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">联系邮箱</label>
                    <Input
                      maxLength={128}
                      placeholder="you@example.com"
                      value={String(profile.email ?? '')}
                      onChange={(e) => updateGroupField('site_profile', 'email', e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">GitHub 主页</label>
                    <Input
                      placeholder="https://github.com/..."
                      value={String(profile.github ?? '')}
                      onChange={(e) => updateGroupField('site_profile', 'github', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">页脚备注</label>
                    <Input
                      maxLength={255}
                      value={String(profile.footerNote ?? '')}
                      onChange={(e) =>
                        updateGroupField('site_profile', 'footerNote', e.target.value)
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-4 border-t border-border pt-5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  SEO 与分享元信息
                </p>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">搜索关键词</label>
                  <Input
                    maxLength={255}
                    placeholder="个人作品, 导航站, 软件下载"
                    value={String(profile.keywords ?? '')}
                    onChange={(e) => updateGroupField('site_profile', 'keywords', e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">网站图标地址</label>
                    <div className="flex gap-2">
                      <Input
                        placeholder="/uploads/icons/... 或 https://..."
                        value={String(profile.favicon ?? '')}
                        onChange={(e) => updateGroupField('site_profile', 'favicon', e.target.value)}
                      />
                      <input
                        ref={faviconFileRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            void handleUploadSettingAsset('site_profile', 'favicon', 'icon', file);
                          }
                          e.target.value = '';
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={uploadingField === 'site_profile.favicon'}
                        onClick={() => faviconFileRef.current?.click()}
                        className="h-9 shrink-0"
                      >
                        <Upload className="size-3.5" />
                        上传
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">分享封面地址</label>
                    <div className="flex gap-2">
                      <Input
                        placeholder="/uploads/wallpapers/... 或 https://..."
                        value={String(profile.shareImage ?? '')}
                        onChange={(e) =>
                          updateGroupField('site_profile', 'shareImage', e.target.value)
                        }
                      />
                      <input
                        ref={shareImgFileRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            void handleUploadSettingAsset(
                              'site_profile',
                              'shareImage',
                              'wallpaper',
                              file,
                            );
                          }
                          e.target.value = '';
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={uploadingField === 'site_profile.shareImage'}
                        onClick={() => shareImgFileRef.current?.click()}
                        className="h-9 shrink-0"
                      >
                        <Upload className="size-3.5" />
                        上传
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4 border-t border-border pt-5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  首页布局与访问控制
                </p>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">首页布局模式</label>
                  <select
                    className="flex h-9 w-full max-w-xs rounded-md border border-input bg-card px-3 text-sm"
                    value={String(profile.layout ?? 'navigation')}
                    onChange={(e) => updateGroupField('site_profile', 'layout', e.target.value)}
                  >
                    <option value="navigation">导航起始页（默认）</option>
                    <option value="portfolio">作品展示（顶部展示个人介绍）</option>
                    <option value="software">软件发布优先</option>
                    <option value="custom">自定义模块顺序</option>
                  </select>
                </div>

                {String(profile.layout ?? 'navigation') === 'custom' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      自定义模块顺序（可选：介绍、作品、软件，用逗号分隔）
                    </label>
                    <Input
                      maxLength={64}
                      value={String(profile.modules ?? '介绍,作品,软件')}
                      onChange={(e) => updateGroupField('site_profile', 'modules', e.target.value)}
                    />
                  </div>
                )}

                <div className="flex items-center justify-between gap-4 rounded-md bg-muted/40 px-3 py-2.5">
                  <div>
                    <p className="text-xs font-medium">对外公开站点内网地址</p>
                    <p className="text-[11px] text-muted-foreground">
                      默认关闭以防泄露内网拓扑；开启后前台才会显示外网/内网切换按钮
                    </p>
                  </div>
                  <Switch
                    checked={Boolean(profile.publishIntranet)}
                    onCheckedChange={(v) => updateGroupField('site_profile', 'publishIntranet', v)}
                  />
                </div>
              </div>

              <div className="pt-1">
                <Button type="submit" disabled={saveMut.isPending}>
                  保存站点信息
                </Button>
              </div>
            </form>
          )}

          {section === 'theme' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveKeys(['default_theme']);
              }}
              className="space-y-4"
            >
              <h2 className="text-base font-semibold">前台默认主题与网格</h2>
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground">
                  默认壁纸（支持内置预设、本地上传或 HTTP(S) 外链）
                </label>
                <div className="flex gap-2">
                  <Input
                    value={String(theme.wallpaperUrl ?? 'preset:dune')}
                    onChange={(e) =>
                      updateGroupField('default_theme', 'wallpaperUrl', e.target.value)
                    }
                  />
                  <input
                    ref={wallpaperFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        void handleUploadSettingAsset(
                          'default_theme',
                          'wallpaperUrl',
                          'wallpaper',
                          file,
                        );
                      }
                      e.target.value = '';
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={uploadingField === 'default_theme.wallpaperUrl'}
                    onClick={() => wallpaperFileRef.current?.click()}
                    className="h-9 shrink-0"
                  >
                    <Upload className="size-3.5" />
                    上传壁纸
                  </Button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['preset:dune', '静谧沙丘'],
                      ['preset:alpine', '暮色山脊'],
                      ['preset:obsidian', '深空微格'],
                    ] as const
                  ).map(([presetId, label]) => (
                    <button
                      key={presetId}
                      type="button"
                      onClick={() => updateGroupField('default_theme', 'wallpaperUrl', presetId)}
                      className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                        theme.wallpaperUrl === presetId
                          ? 'border-primary bg-primary/10 font-medium text-primary'
                          : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    桌面默认列数 (4~10)
                  </label>
                  <Input
                    type="number"
                    min={4}
                    max={10}
                    required
                    value={Number(theme.columns ?? 6)}
                    onChange={(e) =>
                      updateGroupField('default_theme', 'columns', parseNum(e.target.value, 6))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    图标尺寸 (32~128 px)
                  </label>
                  <Input
                    type="number"
                    min={32}
                    max={128}
                    required
                    value={Number(theme.iconSize ?? 58)}
                    onChange={(e) =>
                      updateGroupField('default_theme', 'iconSize', parseNum(e.target.value, 58))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    图标圆角 (0~64 px)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={64}
                    required
                    value={Number(theme.iconRadius ?? 16)}
                    onChange={(e) =>
                      updateGroupField('default_theme', 'iconRadius', parseNum(e.target.value, 16))
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    壁纸模糊度 (0~40 px)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={40}
                    required
                    value={Number(theme.blur ?? 0)}
                    onChange={(e) =>
                      updateGroupField('default_theme', 'blur', parseNum(e.target.value, 0))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    暗色遮罩透明度 (0~0.95)
                  </label>
                  <Input
                    type="number"
                    step="0.01"
                    min={0}
                    max={0.95}
                    required
                    value={Number(theme.maskOpacity ?? 0.34)}
                    onChange={(e) =>
                      updateGroupField(
                        'default_theme',
                        'maskOpacity',
                        parseNum(e.target.value, 0.34),
                      )
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2.5">
                <span className="text-xs font-medium">左侧分类栏默认自动隐藏（鼠标贴边呼出）</span>
                <Switch
                  checked={Boolean(theme.sidebarAutoHide ?? true)}
                  onCheckedChange={(v) => updateGroupField('default_theme', 'sidebarAutoHide', v)}
                />
              </div>

              <div className="pt-2">
                <Button type="submit" disabled={saveMut.isPending}>
                  保存主题配置
                </Button>
              </div>
            </form>
          )}

          {section === 'clock' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveKeys(['clock_config', 'search_config']);
              }}
              className="space-y-4"
            >
              <h2 className="text-base font-semibold">时钟与搜索行为</h2>
              <div className="space-y-2">
                {(
                  [
                    ['visible', '显示顶部数字时钟'],
                    ['is24Hour', '使用 24 小时制'],
                    ['showSeconds', '默认显示秒数'],
                    ['showLunar', '显示农历日期'],
                  ] as const
                ).map(([k, label]) => (
                  <div
                    key={k}
                    className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2.5"
                  >
                    <span className="text-xs font-medium">{label}</span>
                    <Switch
                      checked={Boolean(clock[k] ?? true)}
                      onCheckedChange={(v) => updateGroupField('clock_config', k, v)}
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 pt-2">
                <label className="text-xs font-medium text-muted-foreground">默认搜索引擎</label>
                <select
                  value={String(search.defaultEngine ?? 'bing')}
                  onChange={(e) =>
                    updateGroupField('search_config', 'defaultEngine', e.target.value)
                  }
                  className="flex h-9 w-full max-w-xs rounded-md border border-input bg-card px-3 text-sm"
                >
                  <option value="bing">必应</option>
                  <option value="google">Google</option>
                  <option value="baidu">百度</option>
                  <option value="github">GitHub</option>
                  <option value="crates">Crates.io</option>
                  <option value="bilibili">哔哩哔哩</option>
                  <option value="kaifa">开发者搜索</option>
                </select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2.5">
                  <span className="text-xs font-medium">启用后端代理搜索联想</span>
                  <Switch
                    checked={Boolean(search.enableSuggest ?? true)}
                    onCheckedChange={(v) => updateGroupField('search_config', 'enableSuggest', v)}
                  />
                </div>
                <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2.5">
                  <span className="text-xs font-medium">输入时实时匹配站内作品与软件</span>
                  <Switch
                    checked={Boolean(search.enableLocalFilter ?? true)}
                    onCheckedChange={(v) =>
                      updateGroupField('search_config', 'enableLocalFilter', v)
                    }
                  />
                </div>
                <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2.5">
                  <span className="text-xs font-medium">在新标签页打开外部搜索结果</span>
                  <Switch
                    checked={Boolean(search.openInNewTab ?? true)}
                    onCheckedChange={(v) => updateGroupField('search_config', 'openInNewTab', v)}
                  />
                </div>
              </div>

              <div className="pt-2">
                <Button type="submit" disabled={saveMut.isPending}>
                  保存时钟与搜索配置
                </Button>
              </div>
            </form>
          )}

          {section === 'studio3d' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveKeys(['studio_3d']);
              }}
              className="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">3D 个人工作室配置</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    控制前台 2D/3D 模式入口、默认光照与天气氛围以及桌宠交互选项。
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" asChild>
                  <a href="/3d" target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-3.5" />
                    预览 3D 工作室
                  </a>
                </Button>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2.5">
                  <div>
                    <span className="text-xs font-medium">启用 3D 工作室模式</span>
                    <p className="text-[11px] text-muted-foreground">
                      关闭后，2D 首页将隐藏右上角 3D 入口并停用自动进入 3D
                    </p>
                  </div>
                  <Switch
                    checked={Boolean(studio3d.enabled ?? true)}
                    onCheckedChange={(v) => updateGroupField('studio_3d', 'enabled', v)}
                  />
                </div>

                <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2.5">
                  <span className="text-xs font-medium">允许环境白噪音与交互音效</span>
                  <Switch
                    checked={Boolean(studio3d.enableAudio ?? true)}
                    onCheckedChange={(v) => updateGroupField('studio_3d', 'enableAudio', v)}
                  />
                </div>

                <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2.5">
                  <span className="text-xs font-medium">在场景中展示可抚摸的小猫</span>
                  <Switch
                    checked={Boolean(studio3d.enableCat ?? true)}
                    onCheckedChange={(v) => updateGroupField('studio_3d', 'enableCat', v)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">首次访问默认模式</label>
                  <select
                    value={String(studio3d.defaultMode ?? '2d')}
                    onChange={(e) => updateGroupField('studio_3d', 'defaultMode', e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
                  >
                    <option value="2d">2D 导航首页（默认）</option>
                    <option value="3d">3D 工作室优先</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">默认昼夜光照</label>
                  <select
                    value={String(studio3d.timeMode ?? 'auto')}
                    onChange={(e) => updateGroupField('studio_3d', 'timeMode', e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
                  >
                    <option value="auto">跟随本地时间自动切换</option>
                    <option value="day">温暖白昼</option>
                    <option value="sunset">日落黄昏</option>
                    <option value="night">静谧夜景</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">默认窗外天气</label>
                  <select
                    value={String(studio3d.weather ?? 'clear')}
                    onChange={(e) => updateGroupField('studio_3d', 'weather', e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
                  >
                    <option value="clear">晴朗微云</option>
                    <option value="rain">细雨绵绵</option>
                    <option value="snow">漫天飘雪</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">工作室英文副标</label>
                  <Input
                    maxLength={64}
                    placeholder="PERSONAL STUDIO"
                    value={String(studio3d.tagline ?? 'PERSONAL STUDIO')}
                    onChange={(e) => updateGroupField('studio_3d', 'tagline', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">桌宠小猫昵称</label>
                  <Input
                    maxLength={32}
                    placeholder="橘子"
                    value={String(studio3d.catName ?? '橘子')}
                    onChange={(e) => updateGroupField('studio_3d', 'catName', e.target.value)}
                  />
                </div>
              </div>

              <div className="pt-2">
                <Button type="submit" disabled={saveMut.isPending}>
                  保存 3D 工作室配置
                </Button>
              </div>
            </form>
          )}

          {section === 'health' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveKeys(['health_check']);
              }}
              className="space-y-4"
            >
              <h2 className="text-base font-semibold">站点在线定时探活</h2>
              <p className="text-xs text-muted-foreground">
                开启后，后端将按配置间隔自动探测已勾选“开启后端在线状态探活”的公开站点并更新在线角标与延迟（保存后立即生效，无需重启服务）。
              </p>

              <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2.5">
                <span className="text-xs font-medium">启用后台定时自动探活</span>
                <Switch
                  checked={Boolean(health.enabled ?? false)}
                  onCheckedChange={(v) => updateGroupField('health_check', 'enabled', v)}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    探活周期（秒，60~86400）
                  </label>
                  <Input
                    type="number"
                    min={60}
                    max={86400}
                    required
                    value={Number(health.intervalSeconds ?? 300)}
                    onChange={(e) =>
                      updateGroupField(
                        'health_check',
                        'intervalSeconds',
                        parseNum(e.target.value, 300),
                      )
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    单次请求超时（毫秒，1000~15000）
                  </label>
                  <Input
                    type="number"
                    min={1000}
                    max={15000}
                    step={500}
                    required
                    value={Number(health.timeoutMs ?? 4000)}
                    onChange={(e) =>
                      updateGroupField('health_check', 'timeoutMs', parseNum(e.target.value, 4000))
                    }
                  />
                </div>
              </div>

              <div className="pt-2">
                <Button type="submit" disabled={saveMut.isPending}>
                  保存探活配置
                </Button>
              </div>
            </form>
          )}

          {section === 'security' && (
            <div className="space-y-6">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (canSubmitPwd) pwdMut.mutate();
                }}
                className="space-y-4"
              >
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <KeyRound className="size-4" />
                  修改站长密码
                </h2>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">原密码</label>
                    <Input
                      type="password"
                      autoComplete="current-password"
                      maxLength={128}
                      value={oldPassword}
                      onChange={(e) => setOldPassword(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      新密码（8~128 位字符）
                    </label>
                    <Input
                      type="password"
                      autoComplete="new-password"
                      maxLength={128}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">确认新密码</label>
                    <Input
                      type="password"
                      autoComplete="new-password"
                      maxLength={128}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </div>
                </div>
                {pwdMismatch && (
                  <p className="text-xs text-destructive">两次输入的新密码不一致</p>
                )}
                <Button type="submit" size="sm" disabled={!canSubmitPwd}>
                  更新密码并重新登录
                </Button>
              </form>

              <div className="border-t border-border pt-5">
                <h3 className="text-sm font-semibold">当前活跃会话</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  可随时将不再使用的设备会话强制踢下线。
                </p>

                <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
                  {sessions.map((s) => (
                    <li
                      key={s.sessionId}
                      className="flex items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <code className="text-xs">{s.tokenMasked}</code>
                          {s.isCurrent && <ToneBadge tone="success">当前设备</ToneBadge>}
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                          剩余有效期：{formatSessionRemaining(s.timeoutSecs)}
                        </p>
                      </div>
                      {!s.isCurrent && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => kickMut.mutate(s.sessionId)}
                        >
                          <LogOut className="size-3.5" />
                          强制下线
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              <PublishTokensSection />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
