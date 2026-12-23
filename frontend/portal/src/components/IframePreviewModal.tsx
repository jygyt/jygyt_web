import { useEffect } from 'react';
import { ExternalLink, Flag, X } from 'lucide-react';

interface IframePreviewModalProps {
  title: string;
  url: string;
  onReportBroken?: () => void;
  onClose: () => void;
}

export function IframePreviewModal({
  title,
  url,
  onReportBroken,
  onClose,
}: IframePreviewModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-xs" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 flex h-[82vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-zinc-950 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
          <span className="truncate text-sm font-medium text-white">{title}</span>
          <div className="flex items-center gap-1.5">
            {onReportBroken && (
              <button
                type="button"
                onClick={onReportBroken}
                aria-label="反馈链接无法打开"
                title="反馈链接无法打开"
                className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs text-zinc-300 hover:bg-white/10 hover:text-amber-300"
              >
                <Flag className="size-3.5" />
                <span className="hidden sm:inline">反馈失效</span>
              </button>
            )}
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="在新标签页打开"
              title="在新标签页打开"
              className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <ExternalLink className="size-4" />
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭预览"
              className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
        <iframe
          src={url}
          title={title}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          referrerPolicy="no-referrer"
          className="h-full w-full flex-1 bg-white"
        />
      </div>
    </div>
  );
}
