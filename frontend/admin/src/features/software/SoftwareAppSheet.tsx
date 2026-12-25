import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { adminApi, type SoftwareApp } from '@/lib/api';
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

const optionalHttpUrl = z
  .string()
  .trim()
  .refine((v) => v === '' || isValidHttpUrl(v), '请输入以 http:// 或 https:// 开头的合法链接')
  .default('');

const optionalSlug = z
  .string()
  .trim()
  .max(64, '标识不能超过 64 个字符')
  .refine(
    (v) =>
      v === '' ||
      (!v.startsWith('-') &&
        !v.endsWith('-') &&
        /^[a-z0-9_-]+$/i.test(v) &&
        /[a-z0-9]/i.test(v)),
    '标识仅支持英文字母、数字、连字符和下划线（留空可自动生成）',
  )
  .default('');

const PACKAGE_NAME_RE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

const optionalPackageName = z
  .string()
  .trim()
  .max(255, '应用包名不能超过 255 个字符')
  .refine(
    (v) => v === '' || PACKAGE_NAME_RE.test(v),
    '请输入合法的反向域名包名（如 cn.example.app，至少两段且各段以字母开头）',
  )
  .default('');

const appSchema = z
  .object({
    name: z.string().trim().min(1, '请输入软件名称').max(128, '软件名称不能超过 128 个字符'),
    slug: optionalSlug,
    packageName: optionalPackageName,
    summary: z.string().max(255, '一句话亮点不能超过 255 个字符').default(''),
    description: z.string().max(20000, '详细介绍不能超过 20000 个字符').default(''),
    iconType: z.enum(['image', 'text', 'lucide']).default('lucide'),
    iconValue: z.string().default('Package'),
    iconBg: z.string().trim().max(32, '图标底色不能超过 32 个字符').default('#059669'),
    homepageUrl: optionalHttpUrl,
    repoUrl: optionalHttpUrl,
    screenshots: z.string().default(''),
    instructions: z.string().max(10000, '使用说明不能超过 10000 个字符').default(''),
    requirements: z.string().max(10000, '系统要求不能超过 10000 个字符').default(''),
    faq: z.string().max(10000, '常见问题不能超过 10000 个字符').default(''),
    tagsText: z.string().default(''),
    isFeatured: z.boolean().default(false),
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

type AppFormValues = z.infer<typeof appSchema>;

interface SoftwareAppSheetProps {
  open: boolean;
  app: SoftwareApp | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

export function SoftwareAppSheet({ open, app, onOpenChange, onSaved }: SoftwareAppSheetProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const shotFileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadingShot, setUploadingShot] = useState(false);
  const [legacySlugs, setLegacySlugs] = useState<string[]>([]);

  const form = useForm<AppFormValues>({
    resolver: zodResolver(appSchema),
    defaultValues: {
      name: '',
      slug: '',
      packageName: '',
      summary: '',
      description: '',
      iconType: 'lucide',
      iconValue: 'Package',
      iconBg: '#059669',
      homepageUrl: '',
      repoUrl: '',
      screenshots: '',
      instructions: '',
      requirements: '',
      faq: '',
      tagsText: '',
      isFeatured: false,
      isVisible: true,
    },
  });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    if (app) {
      form.reset({
        name: app.name,
        slug: app.slug,
        packageName: app.packageName ?? '',
        summary: app.summary,
        description: app.description,
        iconType: app.iconType,
        iconValue: app.iconValue,
        iconBg: app.iconBg || '#059669',
        homepageUrl: app.homepageUrl ?? '',
        repoUrl: app.repoUrl ?? '',
        screenshots: app.showcase?.screenshots?.join('\n') ?? '',
        instructions: app.showcase?.instructions ?? '',
        requirements: app.showcase?.requirements ?? '',
        faq: app.showcase?.faq ?? '',
        tagsText: Array.isArray(app.tags) ? app.tags.join(', ') : '',
        isFeatured: app.isFeatured,
        isVisible: app.isVisible,
      });
      setLegacySlugs([]);
      void adminApi
        .listSoftwareLinks(app.id)
        .then((links) => {
          if (!cancelled) {
            setLegacySlugs(links.filter((s) => s !== app.slug));
          }
        })
        .catch(() => {
          if (!cancelled) setLegacySlugs([]);
        });
    } else {
      setLegacySlugs([]);
      form.reset({
        name: '',
        slug: '',
        packageName: '',
        summary: '',
        description: '',
        iconType: 'lucide',
        iconValue: 'Package',
        iconBg: '#059669',
        homepageUrl: '',
        repoUrl: '',
        screenshots: '',
        instructions: '',
        requirements: '',
        faq: '',
        tagsText: '',
        isFeatured: false,
        isVisible: true,
      });
    }
    return () => {
      cancelled = true;
    };
  }, [open, app, form]);

  const handleUploadIcon = async (file: File) => {
    setUploading(true);
    try {
      const res = await adminApi.uploadFile('icon', file);
      form.setValue('iconType', 'image');
      form.setValue('iconValue', res.path, { shouldValidate: true });
      toast.success('软件图标已上传');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '上传失败');
    } finally {
      setUploading(false);
    }
  };

  const handleUploadScreenshot = async (file: File) => {
    setUploadingShot(true);
    try {
      const res = await adminApi.uploadFile('screenshot', file);
      const current = form.getValues('screenshots').trim();
      form.setValue('screenshots', current ? `${current}\n${res.path}` : res.path);
      toast.success('截图已上传并加入列表');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '截图上传失败');
    } finally {
      setUploadingShot(false);
    }
  };

  const handleReleaseLegacySlug = async (slugToRemove: string) => {
    if (!app) return;
    try {
      await adminApi.deleteSoftwareLink(app.id, slugToRemove);
      setLegacySlugs((prev) => prev.filter((s) => s !== slugToRemove));
      toast.success(`已释放历史标识「${slugToRemove}」`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '释放失败');
    }
  };

  const onSubmit = async (values: AppFormValues) => {
    const tags = values.tagsText
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const screenshots = values.screenshots
      .split('\n')
      .map((v) => v.trim())
      .filter(Boolean);
    if (screenshots.some((src) => !/^(https?:\/\/|\/uploads\/)/i.test(src))) {
      toast.error('截图请使用完整的 HTTP(S) 地址或 /uploads/ 路径');
      return;
    }
    const payload = {
      showcase: {
        screenshots,
        requirements: values.requirements,
        instructions: values.instructions,
        faq: values.faq,
      },
      name: values.name,
      slug: values.slug || undefined,
      packageName: values.packageName || null,
      summary: values.summary,
      description: values.description,
      iconType: values.iconType,
      iconValue: values.iconValue,
      iconBg: values.iconBg,
      homepageUrl: values.homepageUrl || null,
      repoUrl: values.repoUrl || null,
      tags,
      isFeatured: values.isFeatured,
      isVisible: values.isVisible,
    };

    try {
      if (app) {
        await adminApi.updateSoftwareApp(app.id, payload);
        toast.success(`已更新软件「${values.name}」`);
      } else {
        await adminApi.createSoftwareApp(payload);
        toast.success(`已创建软件「${values.name}」，现在可以上传安装包了`);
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
            {app ? '编辑软件信息' : '新建软件'}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
            填写软件介绍与图标后，可在版本管理中上传各平台安装包或添加外部下载链接。
          </DialogDescription>
        </div>

        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">软件名称 *</label>
                <Input maxLength={128} placeholder="例如：桌面工具箱" {...form.register('name')} />
                {form.formState.errors.name && (
                  <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">英文标识（可选）</label>
                <Input
                  maxLength={64}
                  placeholder="desktop-toolbox（留空自动生成）"
                  {...form.register('slug')}
                />
                {form.formState.errors.slug && (
                  <p className="text-xs text-destructive">{form.formState.errors.slug.message}</p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                应用包名 / Android Application ID（可选）
              </label>
              <Input
                maxLength={255}
                placeholder="如 cn.example.app，留空不校验"
                className="font-mono text-xs"
                {...form.register('packageName')}
              />
              {form.formState.errors.packageName ? (
                <p className="text-xs text-destructive">
                  {form.formState.errors.packageName.message}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  绑定后上传 Android .apk 时将自动核对清单包名，防止误传其他应用的安装包。
                </p>
              )}
            </div>

            {legacySlugs.length > 0 && (
              <div className="rounded-md border border-border bg-muted/30 p-3">
                <p className="text-xs font-medium text-muted-foreground">
                  已保留的历史分享链接（访问旧地址会自动跳转至当前标识）
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {legacySlugs.map((oldSlug) => (
                    <span
                      key={oldSlug}
                      className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-0.5 font-mono text-[11px] ring-1 ring-border"
                    >
                      /software/{oldSlug}
                      <button
                        type="button"
                        onClick={() => void handleReleaseLegacySlug(oldSlug)}
                        aria-label={`释放历史标识 ${oldSlug}`}
                        title="释放该历史标识"
                        className="rounded-full p-0.5 text-muted-foreground hover:text-destructive"
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">一句话亮点</label>
              <Input
                maxLength={255}
                placeholder="面向效率用户的轻量桌面工具，开箱即用"
                {...form.register('summary')}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">详细介绍</label>
              <Textarea
                rows={4}
                maxLength={20000}
                placeholder="支持多行介绍功能特性、系统要求或使用说明"
                {...form.register('description')}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-muted-foreground">
                  截图地址（每行一个，支持上传或外链）
                </label>
                <input
                  ref={shotFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadScreenshot(file);
                    e.target.value = '';
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={uploadingShot}
                  onClick={() => shotFileRef.current?.click()}
                  className="h-7 px-2 text-xs"
                >
                  <Upload className="size-3" />
                  {uploadingShot ? '上传中...' : '上传截图'}
                </Button>
              </div>
              <Textarea
                rows={2}
                placeholder="/uploads/screenshots/..."
                {...form.register('screenshots')}
              />
            </div>

            {(
              [
                ['requirements', '系统要求'],
                ['instructions', '使用说明'],
                ['faq', '常见问题'],
              ] as const
            ).map(([field, label]) => (
              <div key={field} className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">{label}</label>
                <Textarea rows={2} maxLength={10000} {...form.register(field)} />
              </div>
            ))}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                标签（逗号分隔，最多 20 个）
              </label>
              <Input placeholder="自研, 桌面端, 免费" {...form.register('tagsText')} />
            </div>

            <div className="space-y-3 border-t border-border pt-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                图标与关联链接
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">图标类型</label>
                  <select
                    value={iconType}
                    onChange={(e) => {
                      const next = e.target.value as 'image' | 'text' | 'lucide';
                      const curVal = form.getValues('iconValue');
                      form.setValue('iconType', next);
                      if (next === 'lucide' && !LUCIDE_ICON_NAMES.includes(curVal)) {
                        form.setValue('iconValue', 'Package');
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
                    <option value="lucide">Lucide 图标</option>
                    <option value="image">图片图标</option>
                    <option value="text">文字图标</option>
                  </select>
                </div>

                {iconType !== 'image' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">图标底色</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={
                          /^#[0-9a-fA-F]{6}$/.test(form.watch('iconBg'))
                            ? form.watch('iconBg')
                            : '#059669'
                        }
                        onChange={(e) => form.setValue('iconBg', e.target.value)}
                        className="h-9 w-11 cursor-pointer rounded border border-input bg-card p-1"
                      />
                      <Input maxLength={32} {...form.register('iconBg')} className="font-mono text-xs" />
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  {iconType === 'image'
                    ? '图标路径'
                    : iconType === 'lucide'
                      ? '选择 Lucide 图标'
                      : '图标文字（1~2 字）'}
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
                  <img
                    src={iconValue}
                    alt="图标预览"
                    className="mt-1.5 size-10 rounded-lg border border-border object-contain p-1"
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">官网 / 文档链接</label>
                  <Input placeholder="https://..." {...form.register('homepageUrl')} />
                  {form.formState.errors.homepageUrl && (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.homepageUrl.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">源码仓库</label>
                  <Input placeholder="https://github.com/..." {...form.register('repoUrl')} />
                  {form.formState.errors.repoUrl && (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.repoUrl.message}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-2 border-t border-border pt-4">
              <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2">
                <span className="text-xs font-medium">在前台「软件下载」公开展示</span>
                <Switch
                  checked={form.watch('isVisible')}
                  onCheckedChange={(v) => form.setValue('isVisible', v)}
                />
              </div>
              <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2">
                <span className="text-xs font-medium">置顶推荐软件</span>
                <Switch
                  checked={form.watch('isFeatured')}
                  onCheckedChange={(v) => form.setValue('isFeatured', v)}
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-border px-6 py-3.5">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting && <Loader2 className="size-4 animate-spin" />}
              {app ? '保存修改' : '创建软件'}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Dialog>
  );
}
