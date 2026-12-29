import { Download, Eye, EyeOff, Globe, Network, Shield, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { useLocalPrefStore } from '@/stores/useLocalPrefStore';

interface TopBarActionsProps {
  softwareActive: boolean;
  softwareCount: number;
  hasIntranet: boolean;
  minimalMode: boolean;
  onToggleMinimal: () => void;
  onToggleSoftware: () => void;
  onOpenPrefs: () => void;
}

export function TopBarActions({
  softwareActive,
  softwareCount,
  hasIntranet,
  minimalMode,
  onToggleMinimal,
  onToggleSoftware,
  onOpenPrefs,
}: TopBarActionsProps) {
  const networkMode = useLocalPrefStore((s) => s.networkMode);
  const toggleNetworkMode = useLocalPrefStore((s) => s.toggleNetworkMode);

  return (
    <div className="fixed right-4 top-4 z-30 flex items-center gap-2">
      <a href="/3d" className="portal-glass flex h-9 items-center rounded-full px-3 text-xs font-semibold text-white hover:bg-white/25" title="进入 3D 工作室">3D</a>
      <button
        type="button"
        onClick={onToggleSoftware}
        aria-label={softwareActive ? '返回网站导航' : '打开软件下载中心'}
        title={softwareActive ? '返回网站导航' : '软件下载中心'}
        className={`portal-glass inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
          softwareActive
            ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200'
            : 'text-white hover:bg-white/25'
        }`}
      >
        <Download className="size-3.5" />
        <span className="hidden sm:inline">软件下载</span>
        {softwareCount > 0 && (
          <span className="rounded-full bg-white/15 px-1.5 text-[10px] tabular-nums">
            {softwareCount}
          </span>
        )}
      </button>

      {hasIntranet && (
        <button
          type="button"
          onClick={() => {
            const next = toggleNetworkMode();
            toast.success(next === 'intranet' ? '已切换为内网优先' : '已切换为外网优先');
          }}
          aria-label={
            networkMode === 'intranet' ? '当前内网优先，点击切回外网' : '当前外网优先，点击切换内网'
          }
          title={networkMode === 'intranet' ? '内网优先（点击切换）' : '外网优先（点击切换）'}
          className={`portal-glass inline-flex size-9 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
            networkMode === 'intranet'
              ? 'border-sky-400/60 bg-sky-500/25 text-sky-200'
              : 'text-white hover:bg-white/25'
          }`}
        >
          {networkMode === 'intranet' ? <Network className="size-4" /> : <Globe className="size-4" />}
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          onToggleMinimal();
          toast.success(minimalMode ? '已恢复标准视图' : '已切换为极简模式');
        }}
        aria-label={minimalMode ? '退出极简模式' : '进入极简模式'}
        title={minimalMode ? '退出极简模式' : '极简模式'}
        className={`portal-glass inline-flex size-9 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
          minimalMode
            ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200'
            : 'text-white hover:bg-white/25'
        }`}
      >
        {minimalMode ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
      </button>

      <button
        type="button"
        onClick={onOpenPrefs}
        aria-label="外观微调与关于本站"
        title="外观微调与关于"
        className="portal-glass inline-flex size-9 items-center justify-center rounded-full text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        <SlidersHorizontal className="size-4" />
      </button>

      <a
        href="/admin/"
        aria-label="进入后台管理"
        title="后台管理"
        className="portal-glass inline-flex size-9 items-center justify-center rounded-full text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        <Shield className="size-4" />
      </a>
    </div>
  );
}
