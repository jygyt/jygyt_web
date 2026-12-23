import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, History, RotateCcw, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EmptyState, Skeleton } from '@/components/ui/primitives';
import { adminApi } from '@/lib/api';
import { formatRelativeTime } from '@/lib/utils';

export function SnapshotsPage() {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const { data: snapshots = [], isLoading } = useQuery({
    queryKey: ['admin-snapshots'],
    queryFn: adminApi.listSnapshots,
  });

  const restoreMut = useMutation({
    mutationFn: adminApi.restoreSnapshot,
    onSuccess: () => {
      toast.success('已回滚至所选快照（回滚前状态已自动备份）');
      void queryClient.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const importMut = useMutation({
    mutationFn: adminApi.importBackup,
    onSuccess: () => {
      toast.success('导航配置 JSON 备份已导入生效');
      void queryClient.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleExport = async () => {
    try {
      const payload = await adminApi.exportBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nav-portal-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('备份文件已下载');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '导出失败');
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const json = JSON.parse(text) as Record<string, unknown>;
      if (!window.confirm('导入将覆盖当前分类、作品与站点配置（导入前会自动生成回滚快照），确认继续吗？')) {
        return;
      }
      importMut.mutate(json);
    } catch {
      toast.error('JSON 文件格式无法解析');
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight leading-tight">快照回滚与备份</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            最近 10 次快照和 JSON 备份仅包含站点、分组和设置。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportFile(file);
              e.target.value = '';
            }}
          />
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
            <Upload className="size-3.5" />
            导入 JSON
          </Button>
          <Button size="sm" onClick={() => void handleExport()}>
            <Download className="size-3.5" />
            导出导航配置
          </Button>
        </div>
      </div>

      <details className="rounded-lg border border-border bg-card p-4 text-sm">
        <summary className="cursor-pointer font-medium">完整备份与恢复（含软件、安装包和图片）</summary>
        <div className="mt-3 space-y-2 text-muted-foreground">
          <p>在部署服务器的项目根目录执行以下命令。备份期间网站会短暂停服。</p>
          <code className="block break-all rounded bg-muted p-2">python scripts/portal_backup.py backup</code>
          <p>备份保存在 backups 目录，包含数据库及上传文件。请妥善保管并复制到其他设备。</p>
          <p>恢复会覆盖数据库和上传文件。请先按项目 README 校验备份，并确认来源可信。</p>
        </div>
      </details>

      {/* 按 ui-craft 原则：时间轴型变更历史不用表格，使用垂直连接线 Timeline */}
      <div className="rounded-lg border border-border bg-card p-6">
        {isLoading ? (
          <div className="space-y-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : snapshots.length === 0 ? (
          <EmptyState
            icon={<History className="size-5" />}
            title="尚无历史快照"
            description="在你新增、编辑、排序或删除分类与站点时，系统会自动留存可回滚快照。"
          />
        ) : (
          <ol className="relative ml-3 space-y-6 border-l border-border">
            {snapshots.map((snap, idx) => (
              <li key={snap.id} className="relative pl-6">
                <span
                  className={`absolute -left-[5.5px] top-1.5 size-2.5 rounded-full ring-4 ring-card ${
                    idx === 0 ? 'bg-primary' : 'bg-muted-foreground/50'
                  }`}
                />
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{snap.summary}</p>
                    <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                      快照 #{snap.id} · {snap.groupCount} 个分类 · {snap.siteCount} 个作品 ·{' '}
                      <span title={new Date(snap.createdAt).toLocaleString('zh-CN')}>
                        {formatRelativeTime(snap.createdAt)}
                      </span>
                    </p>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    disabled={restoreMut.isPending}
                    onClick={() => {
                      if (window.confirm(`确认将全部站点与设置回滚至快照 #${snap.id}（${snap.summary}）吗？`)) {
                        restoreMut.mutate(snap.id);
                      }
                    }}
                  >
                    <RotateCcw className="size-3.5" />
                    回滚到此版本
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
