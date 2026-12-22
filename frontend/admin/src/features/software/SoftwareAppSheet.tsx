import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { adminApi, type SoftwareApp } from '@/lib/api';

const appSchema = z.object({
  name: z.string().trim().min(1, '请输入软件名称'),
  slug: z.string().default(''),
  summary: z.string().default(''),
  description: z.string().default(''),
  iconType: z.enum(['image', 'text', 'lucide']).default('lucide'),
  iconValue: z.string().default('Package'),
  iconBg: z.string().default('#059669'),
  homepageUrl: z.string().default(''),
  repoUrl: z.string().default(''),
  tagsText: z.string().default(''),
  isFeatured: z.boolean().default(false),
  isVisible: z.boolean().default(true),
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
  const [uploading, setUploading] = useState(false);

  const form = useForm<AppFormValues>({
    resolver: zodResolver(appSchema),
    defaultValues: {
      name: '',
      slug: '',
      summary: '',
      description: '',
      iconType: 'lucide',
      iconValue: 'Package',
      iconBg: '#059669',
      homepageUrl: '',
      repoUrl: '',
      tagsText: '',
      isFeatured: false,
      isVisible: true,
    },
  });

  useEffect(() => {
    if (!open) return;
    if (app) {
      form.reset({
        name: app.name,
        slug: app.slug,
        summary: app.summary,
        description: app.description,
        iconType: app.iconType,
        iconValue: app.iconValue,
        iconBg: app.iconBg || '#059669',
        homepageUrl: app.homepageUrl ?? '',
        repoUrl: app.repoUrl ?? '',
        tagsText: Array.isArray(app.tags) ? app.tags.join(', ') : '',
        isFeatured: app.isFeatured,
        isVisible: app.isVisible,
      });
    } else {
      form.reset({
        name: '',
        slug: '',
        summary: '',
        description: '',
        iconType: 'lucide',
        iconValue: 'Package',
        iconBg: '#059669',
        homepageUrl: '',
        repoUrl: '',
        tagsText: '',
        isFeatured: false,
        isVisible: true,
      });
    }
  }, [open, app, form]);

  const handleUploadIcon = async (file: File) => {
    setUploading(true);
    try {
      const res = await adminApi.uploadFile('icon', file);
      form.setValue('iconType', 'image');
      form.setValue('iconValue', res.path);
      toast.success('软件图标已上传');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '上传失败');
    } finally {
      setUploading(false);
    }
  };

  const onSubmit = async (values: AppFormValues) => {
    const tags = values.tagsText
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      name: values.name,
      slug: values.slug || undefined,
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
                <Input placeholder="例如：桌面工具箱" {...form.register('name')} />
                {form.formState.errors.name && (
                  <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">英文标识（可选）</label>
                <Input placeholder="desktop-toolbox" {...form.register('slug')} />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">一句话亮点</label>
              <Input placeholder="面向效率用户的轻量桌面工具，开箱即用" {...form.register('summary')} />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">详细介绍</label>
              <Textarea
                rows={4}
                placeholder="支持多行介绍功能特性、系统要求或使用说明"
                {...form.register('description')}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">标签（逗号分隔）</label>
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
                    {...form.register('iconType')}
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
                        value={form.watch('iconBg') || '#059669'}
                        onChange={(e) => form.setValue('iconBg', e.target.value)}
                        className="h-9 w-11 cursor-pointer rounded border border-input bg-card p-1"
                      />
                      <Input {...form.register('iconBg')} className="font-mono text-xs" />
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  {iconType === 'image'
                    ? '图标路径'
                    : iconType === 'lucide'
                      ? 'Lucide 图标名（如 Package、Cpu、Terminal、Rocket）'
                      : '图标文字（1~2 字）'}
                </label>
                <div className="flex items-center gap-2">
                  <Input {...form.register('iconValue')} />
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
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">源码仓库</label>
                  <Input placeholder="https://github.com/..." {...form.register('repoUrl')} />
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
