import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { adminApi, type AdminGroupItem, type NavSite } from '@/lib/api';
import { LUCIDE_ICON_NAMES, resolveLucideIcon } from '@/lib/icons';

function isValidHttpUrl(v: string): boolean {
  if (!/^https?:\/\/.+/i.test(v)) return false;
  try {
    const parsed = new URL(v);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const requiredHttpUrl = z
  .string()
  .trim()
  .min(1, '请输入访问链接')
  .refine(isValidHttpUrl, '请输入以 http:// 或 https:// 开头的合法链接');

const optionalHttpUrl = z
  .string()
  .trim()
  .refine((v) => v === '' || isValidHttpUrl(v), '请输入以 http:// 或 https:// 开头的合法链接')
  .default('');

const siteSchema = z
  .object({
    groupId: z.coerce.number().min(1, '请选择所属分类'),
    title: z.string().trim().min(1, '请输入站点标题').max(128, '标题不能超过 128 个字符'),
    description: z.string().max(2000, '简介不能超过 2000 个字符').default(''),
    url: requiredHttpUrl,
    intranetUrl: optionalHttpUrl,
    repoUrl: optionalHttpUrl,
    iconType: z.enum(['image', 'text', 'lucide']).default('text'),
    iconValue: z.string().default(''),
    iconBg: z.string().trim().max(32, '图标底色不能超过 32 个字符').default('#059669'),
    cardSize: z.enum(['1x1', '2x1', '2x2']).default('1x1'),
    openMode: z.enum(['new_tab', 'current', 'iframe']).default('new_tab'),
    tagsText: z.string().default(''),
    isFeatured: z.boolean().default(false),
    enableHealthCheck: z.boolean().default(false),
    isVisible: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    const iconVal = val.iconValue.trim();
    if (val.iconType === 'image' && iconVal && !/^(\/uploads\/|https?:\/\/)/i.test(iconVal)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['iconValue'],
        message: '图片图标请使用 /uploads/ 路径或 http(s):// 链接',
      });
    }
  });

type SiteFormValues = z.infer<typeof siteSchema>;

interface SiteSheetProps {
  open: boolean;
  site: NavSite | null;
  groups: AdminGroupItem[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

export function SiteSheet({ open, site, groups, onOpenChange, onSaved }: SiteSheetProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [uploading, setUploading] = useState(false);

  const form = useForm<SiteFormValues>({
    resolver: zodResolver(siteSchema),
    defaultValues: {
      groupId: groups[0]?.id ?? 1,
      title: '',
      description: '',
      url: '',
      intranetUrl: '',
      repoUrl: '',
      iconType: 'text',
      iconValue: '',
      iconBg: '#059669',
      cardSize: '1x1',
      openMode: 'new_tab',
      tagsText: '',
      isFeatured: false,
      enableHealthCheck: false,
      isVisible: true,
    },
  });

  useEffect(() => {
    if (!open) return;
    if (site) {
      form.reset({
        groupId: site.groupId,
        title: site.title,
        description: site.description,
        url: site.url,
        intranetUrl: site.intranetUrl ?? '',
        repoUrl: site.repoUrl ?? '',
        iconType: site.iconType,
        iconValue: site.iconValue,
        iconBg: site.iconBg || '#059669',
        cardSize: site.cardSize,
        openMode: site.openMode,
        tagsText: Array.isArray(site.tags) ? site.tags.join(', ') : '',
        isFeatured: site.isFeatured,
        enableHealthCheck: site.enableHealthCheck,
        isVisible: site.isVisible,
      });
    } else {
      form.reset({
        groupId: groups[0]?.id ?? 1,
        title: '',
        description: '',
        url: '',
        intranetUrl: '',
        repoUrl: '',
        iconType: 'text',
        iconValue: '',
        iconBg: '#059669',
        cardSize: '1x1',
        openMode: 'new_tab',
        tagsText: '',
        isFeatured: false,
        enableHealthCheck: false,
        isVisible: true,
      });
    }
  }, [open, site, groups, form]);

  const handleFetchMeta = async () => {
    const rawUrl = form.getValues('url').trim();
    if (!rawUrl) {
      toast.error('请先输入目标网址');
      return;
    }
    setFetchingMeta(true);
    try {
      const meta = await adminApi.fetchMeta(rawUrl);
      if (meta.title && !form.getValues('title')) {
        form.setValue('title', meta.title);
      }
      if (meta.description && !form.getValues('description')) {
        form.setValue('description', meta.description);
      }
      if (meta.iconPath) {
        form.setValue('iconType', 'image');
        form.setValue('iconValue', meta.iconPath);
      }
      toast.success(meta.iconPath ? '已抓取标题、简介并本地缓存图标' : '已抓取标题与简介');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '抓取失败');
    } finally {
      setFetchingMeta(false);
    }
  };

  const handleUploadIcon = async (file: File) => {
    setUploading(true);
    try {
      const res = await adminApi.uploadFile('icon', file);
      form.setValue('iconType', 'image');
      form.setValue('iconValue', res.path, { shouldValidate: true });
      toast.success('图标上传成功');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '上传失败');
    } finally {
      setUploading(false);
    }
  };

  const onSubmit = async (values: SiteFormValues) => {
    const tags = values.tagsText
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      groupId: values.groupId,
      title: values.title,
      description: values.description,
      url: values.url,
      intranetUrl: values.intranetUrl || null,
      repoUrl: values.repoUrl || null,
      iconType: values.iconType,
      iconValue: values.iconValue,
      iconBg: values.iconBg,
      cardSize: values.cardSize,
      openMode: values.openMode,
      tags,
      isFeatured: values.isFeatured,
      enableHealthCheck: values.enableHealthCheck,
      isVisible: values.isVisible,
    };

    try {
      if (site) {
        await adminApi.updateSite(site.id, payload);
        toast.success(`已更新「${values.title}」`);
      } else {
        await adminApi.createSite(payload);
        toast.success(`已新增「${values.title}」`);
      }
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '保存失败');
    }
  };

  const iconType = form.watch('iconType');
  const iconValue = form.watch('iconValue');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <div className="border-b border-border px-6 py-4">
          <DialogTitle className="text-base font-semibold">
            {site ? '编辑作品 / 资源' : '新增作品 / 资源'}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
            支持自动抓取远程站点元信息与本地缓存 Favicon。
          </DialogDescription>
        </div>

        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-1 flex-col overflow-hidden"
        >
          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {/* 基础信息组 */}
            <section className="space-y-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                基础信息
              </p>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">访问链接 *</label>
                <div className="flex gap-2">
                  <Input placeholder="https://example.com" {...form.register('url')} />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={fetchingMeta}
                    onClick={() => void handleFetchMeta()}
                    className="h-9 shrink-0"
                  >
                    {fetchingMeta ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="size-3.5" />
                    )}
                    抓图/简介
                  </Button>
                </div>
                {form.formState.errors.url && (
                  <p className="text-xs text-destructive">{form.formState.errors.url.message}</p>
                )}
              </div>

              {groups.length === 0 && (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-600 dark:text-amber-300">
                  当前还没有任何分类，请先在「分类管理」中创建一个分类后再添加站点。
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">标题 *</label>
                  <Input maxLength={128} placeholder="项目或站点名称" {...form.register('title')} />
                  {form.formState.errors.title && (
                    <p className="text-xs text-destructive">{form.formState.errors.title.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">所属分类 *</label>
                  <select
                    {...form.register('groupId')}
                    className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">一句话简介</label>
                <Textarea
                  maxLength={2000}
                  placeholder="简要说明项目亮点或用途（悬停与 2×1/2×2 大卡展示）"
                  {...form.register('description')}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  标签（逗号分隔，最多 20 个）
                </label>
                <Input placeholder="自研, 开源, Rust" {...form.register('tagsText')} />
              </div>
            </section>

            {/* 图标与卡片规格 */}
            <section className="space-y-4 border-t border-border pt-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                图标与展示形态
              </p>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">图标类型</label>
                  <select
                    value={iconType}
                    onChange={(e) => {
                      const next = e.target.value as 'image' | 'text' | 'lucide';
                      const curVal = form.getValues('iconValue');
                      form.setValue('iconType', next);
                      if (next === 'lucide' && !LUCIDE_ICON_NAMES.includes(curVal)) {
                        form.setValue('iconValue', 'Compass');
                      } else if (
                        next === 'text' &&
                        (/^(\/uploads\/|https?:\/\/)/i.test(curVal) ||
                          LUCIDE_ICON_NAMES.includes(curVal))
                      ) {
                        form.setValue('iconValue', '');
                      } else if (next === 'image' && LUCIDE_ICON_NAMES.includes(curVal)) {
                        form.setValue('iconValue', '');
                      }
                    }}
                    className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  >
                    <option value="image">图片 / Favicon</option>
                    <option value="lucide">Lucide 图标</option>
                    <option value="text">文字图标</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">卡片规格</label>
                  <select
                    {...form.register('cardSize')}
                    className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  >
                    <option value="1x1">1×1 标准图标</option>
                    <option value="2x1">2×1 横向作品卡</option>
                    <option value="2x2">2×2 重点大卡</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">打开方式</label>
                  <select
                    {...form.register('openMode')}
                    className="flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  >
                    <option value="new_tab">新标签页</option>
                    <option value="current">当前窗口</option>
                    <option value="iframe">内嵌弹窗</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  {iconType === 'image'
                    ? '图标地址（支持本地上传或外链）'
                    : iconType === 'lucide'
                      ? '选择 Lucide 图标'
                      : '文字内容（1~2 字）'}
                </label>
                {iconType === 'lucide' ? (
                  <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                    {LUCIDE_ICON_NAMES.map((ic) => {
                      const Ic = resolveLucideIcon(ic);
                      const active = iconValue === ic;
                      return (
                        <button
                          key={ic}
                          type="button"
                          onClick={() => form.setValue('iconValue', ic)}
                          title={ic}
                          className={`flex flex-col items-center gap-1 rounded-md border px-2 py-2 text-[10px] transition-colors ${
                            active
                              ? 'border-primary bg-primary/10 font-medium text-primary'
                              : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                          }`}
                        >
                          <Ic className="size-4" />
                          <span className="w-full truncate text-center">{ic}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <Input
                      maxLength={iconType === 'text' ? 32 : 2048}
                      {...form.register('iconValue')}
                      placeholder={iconType === 'image' ? '/uploads/icons/...' : ''}
                    />
                    {iconType === 'image' && (
                      <>
                        <input
                          ref={fileRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void handleUploadIcon(file);
                            e.target.value = '';
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={uploading}
                          onClick={() => fileRef.current?.click()}
                          className="h-9 shrink-0"
                        >
                          <Upload className="size-3.5" />
                          上传
                        </Button>
                      </>
                    )}
                  </div>
                )}
                {form.formState.errors.iconValue && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.iconValue.message}
                  </p>
                )}
                {iconType === 'image' && iconValue && (
                  <div className="mt-2 flex items-center gap-2">
                    <img
                      src={iconValue}
                      alt="预览"
                      className="size-10 rounded-lg border border-border object-contain p-1"
                    />
                    <span className="truncate text-xs text-muted-foreground">{iconValue}</span>
                  </div>
                )}
              </div>

              {iconType !== 'image' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">图标底色</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(form.watch('iconBg')) ? form.watch('iconBg') : '#059669'}
                      onChange={(e) => form.setValue('iconBg', e.target.value)}
                      className="h-9 w-12 cursor-pointer rounded border border-input bg-card p-1"
                    />
                    <Input
                      maxLength={32}
                      {...form.register('iconBg')}
                      className="max-w-[140px] font-mono text-xs"
                    />
                  </div>
                  {form.formState.errors.iconBg && (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.iconBg.message}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* 扩展地址与开关 */}
            <section className="space-y-4 border-t border-border pt-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                扩展链接与状态
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">内网地址（可选）</label>
                  <Input placeholder="http://192.168.1.10:3000" {...form.register('intranetUrl')} />
                  {form.formState.errors.intranetUrl && (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.intranetUrl.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">源码仓库（可选）</label>
                  <Input placeholder="https://github.com/..." {...form.register('repoUrl')} />
                  {form.formState.errors.repoUrl && (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.repoUrl.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2">
                  <span className="text-xs font-medium">在前台公开显示</span>
                  <Switch
                    checked={form.watch('isVisible')}
                    onCheckedChange={(v) => form.setValue('isVisible', v)}
                  />
                </div>
                <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2">
                  <span className="text-xs font-medium">标记为重点推荐作品</span>
                  <Switch
                    checked={form.watch('isFeatured')}
                    onCheckedChange={(v) => form.setValue('isFeatured', v)}
                  />
                </div>
                <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2">
                  <span className="text-xs font-medium">开启后端在线状态探活</span>
                  <Switch
                    checked={form.watch('enableHealthCheck')}
                    onCheckedChange={(v) => form.setValue('enableHealthCheck', v)}
                  />
                </div>
              </div>
            </section>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-3.5">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting || groups.length === 0}>
              {form.formState.isSubmitting && <Loader2 className="size-4 animate-spin" />}
              {site ? '保存修改' : '确认创建'}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Dialog>
  );
}
