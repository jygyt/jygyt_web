import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, KeyRound, LogOut, Palette, Search, Shield, Sliders } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Input, Textarea } from '@/components/ui/input';
import { Skeleton, ToneBadge } from '@/components/ui/primitives';
import { adminApi, type SettingsMap } from '@/lib/api';

type SettingsSection = 'profile' | 'theme' | 'clock' | 'health' | 'security';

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
};

function parseNum(raw: string, fallback: number): number {
  if (raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function formatSessionRemaining(secs: number): string {
  if (secs <= 0) return '长期';
  if (secs < 3600) return `${Math.max(1, Math.round(secs / 60))} 分钟`;
  return `${Math.round(secs / 3600)} 小时`;
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const [section, setSection] = useState<SettingsSection>('profile');
  const [draft, setDraft] = useState<SettingsMap>({});
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const { data: settings, isLoading } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: adminApi.getSettings,
  });

  const { data: sessions = [], refetch: refetchSessions } = useQuery({
    queryKey: ['admin-sessions'],
    queryFn: adminApi.listSessions,
    enabled: section === 'security',
  });

  useEffect(() => {
    if (settings) setDraft(settings);
  }, [settings]);

  const saveMut = useMutation({
    mutationFn: adminApi.updateSettings,
    onSuccess: () => {
      toast.success('站点设置已保存并同步到前台');
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const pwdMut = useMutation({
    mutationFn: () => adminApi.changePassword(oldPassword, newPassword),
    onSuccess: () => {
      toast.success('密码修改成功，请使用新密码重新登录');
      setOldPassword('');
      setNewPassword('');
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
    setDraft((prev) => ({
      ...prev,
      [groupKey]: {
        ...(prev[groupKey] ?? {}),
        [field]: value,
      },
    }));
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
  const health = (draft.health_check ?? {}) as Record<string, unknown>;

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
            <div className="space-y-5">
              <h2 className="text-base font-semibold">站点基本信息与首页布局</h2>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">网站标题</label>
                  <Input
                    value={String(profile.title ?? '')}
                    onChange={(e) => updateGroupField('site_profile', 'title', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">副标题 / 简介</label>
                  <Input
                    value={String(profile.subtitle ?? '')}
                    onChange={(e) => updateGroupField('site_profile', 'subtitle', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">个人介绍</label>
                  <Textarea
                    rows={3}
                    placeholder="用于“作品展示 / 自定义”首页布局与关于弹窗中展示"
                    value={String(profile.intro ?? '')}
                    onChange={(e) => updateGroupField('site_profile', 'intro', e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">ICP 备案号</label>
                    <Input
                      placeholder="例如：苏ICP备2026xxxxxx号"
                      value={String(profile.icp ?? '')}
                      onChange={(e) => updateGroupField('site_profile', 'icp', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">联系邮箱</label>
                    <Input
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
                    placeholder="个人作品, 导航站, 软件下载"
                    value={String(profile.keywords ?? '')}
                    onChange={(e) => updateGroupField('site_profile', 'keywords', e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">网站图标地址</label>
                    <Input
                      placeholder="/uploads/icons/... 或 https://..."
                      value={String(profile.favicon ?? '')}
                      onChange={(e) => updateGroupField('site_profile', 'favicon', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">分享封面地址</label>
                    <Input
                      placeholder="/uploads/wallpapers/... 或 https://..."
                      value={String(profile.shareImage ?? '')}
                      onChange={(e) =>
                        updateGroupField('site_profile', 'shareImage', e.target.value)
                      }
                    />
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
                      自定义模块顺序（可选：介绍、作品、软件，用英文逗号分隔）
                    </label>
                    <Input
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
                <Button
                  disabled={saveMut.isPending}
                  onClick={() => saveKeys(['site_profile'])}
                >
                  保存站点信息
                </Button>
              </div>
            </div>
          )}

          {section === 'theme' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold">前台默认主题与网格</h2>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  默认壁纸（preset:dune / preset:alpine / preset:obsidian 或 /uploads/...）
                </label>
                <Input
                  value={String(theme.wallpaperUrl ?? 'preset:dune')}
                  onChange={(e) => updateGroupField('default_theme', 'wallpaperUrl', e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">桌面默认列数 (5~8)</label>
                  <Input
                    type="number"
                    min={5}
                    max={8}
                    value={Number(theme.columns ?? 6)}
                    onChange={(e) =>
                      updateGroupField('default_theme', 'columns', parseNum(e.target.value, 6))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">图标尺寸 (px)</label>
                  <Input
                    type="number"
                    min={44}
                    max={76}
                    value={Number(theme.iconSize ?? 58)}
                    onChange={(e) =>
                      updateGroupField('default_theme', 'iconSize', parseNum(e.target.value, 58))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">图标圆角 (px)</label>
                  <Input
                    type="number"
                    min={0}
                    max={32}
                    value={Number(theme.iconRadius ?? 16)}
                    onChange={(e) =>
                      updateGroupField('default_theme', 'iconRadius', parseNum(e.target.value, 16))
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">壁纸模糊度 (px)</label>
                  <Input
                    type="number"
                    min={0}
                    max={20}
                    value={Number(theme.blur ?? 0)}
                    onChange={(e) =>
                      updateGroupField('default_theme', 'blur', parseNum(e.target.value, 0))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    暗色遮罩透明度 (0~0.75)
                  </label>
                  <Input
                    type="number"
                    step="0.05"
                    min={0}
                    max={0.75}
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
                <Button disabled={saveMut.isPending} onClick={() => saveKeys(['default_theme'])}>
                  保存主题配置
                </Button>
              </div>
            </div>
          )}

          {section === 'clock' && (
            <div className="space-y-4">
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
                <Button
                  disabled={saveMut.isPending}
                  onClick={() => saveKeys(['clock_config', 'search_config'])}
                >
                  保存时钟与搜索配置
                </Button>
              </div>
            </div>
          )}

          {section === 'health' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold">站点在线定时探活</h2>
              <p className="text-xs text-muted-foreground">
                开启后，后端将按配置间隔自动探测已勾选“开启后端在线状态探活”的公开站点并更新在线角标与延迟（无需重启服务）。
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
                    value={Number(health.timeoutMs ?? 4000)}
                    onChange={(e) =>
                      updateGroupField('health_check', 'timeoutMs', parseNum(e.target.value, 4000))
                    }
                  />
                </div>
              </div>

              <div className="pt-2">
                <Button disabled={saveMut.isPending} onClick={() => saveKeys(['health_check'])}>
                  保存探活配置
                </Button>
              </div>
            </div>
          )}

          {section === 'security' && (
            <div className="space-y-6">
              <div className="space-y-4">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <KeyRound className="size-4" />
                  修改站长密码
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">原密码</label>
                    <Input
                      type="password"
                      value={oldPassword}
                      onChange={(e) => setOldPassword(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      新密码（至少 8 位）
                    </label>
                    <Input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  </div>
                </div>
                <Button
                  size="sm"
                  disabled={pwdMut.isPending || newPassword.length < 8}
                  onClick={() => pwdMut.mutate()}
                >
                  更新密码并重新登录
                </Button>
              </div>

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
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
