import { useEffect } from 'react';
import { ExternalLink, X } from 'lucide-react';

interface IframePreviewModalProps {
  title: string;
  url: string;
  onClose: () => void;
}

export function IframePreviewModal({ title, url, onClose }: IframePreviewModalProps) {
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
        <iframe src={url} title={title} className="h-full w-full flex-1 bg-white" />
      </div>
    </div>
  );
}
