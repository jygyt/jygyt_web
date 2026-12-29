import { StrictMode, lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { useLocalPrefStore } from '@/stores/useLocalPrefStore';
import { navigatePortal, PORTAL_NAVIGATE_EVENT } from '@/utils/navigation';
import { App } from './App';
import './index.css';

// Strictly lazy-loaded so the 2D portal bundle never downloads Three.js
const StudioPage = lazy(() => import('./scene3d/StudioPage'));

function isStudioPath(pathname: string): boolean {
  return pathname === '/3d' || pathname === '/3d/';
}

function resolveInitialPath(): string {
  const { pathname, search } = window.location;
  if (pathname === '/' || pathname === '') {
    const sp = new URLSearchParams(search);
    if (sp.get('mode') === '2d') {
      useLocalPrefStore.getState().setPreferredMode('2d');
      return '/';
    }
    if (!search && useLocalPrefStore.getState().preferredMode === '3d') {
      window.history.replaceState(null, '', '/3d');
      return '/3d';
    }
  }
  return pathname;
}

function RootRouter() {
  const [pathname, setPathname] = useState<string>(() => resolveInitialPath());

  useEffect(() => {
    const sync = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', sync);
    window.addEventListener(PORTAL_NAVIGATE_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener(PORTAL_NAVIGATE_EVENT, sync);
    };
  }, []);

  if (isStudioPath(pathname)) {
    return (
      <Suspense
        fallback={
          <div
            className="fixed inset-0 flex flex-col items-center justify-center gap-3 text-[#583c2f]"
            style={{ background: 'radial-gradient(ellipse at 48% 36%, #fff9ea, #f4ddbf)' }}
          >
            <div className="size-8 animate-spin rounded-full border-2 border-[#5a7056]/30 border-t-[#5a7056]" />
            <p className="text-xs font-medium">正在布置 3D 个人工作室…</p>
            <button
              type="button"
              onClick={() => {
                useLocalPrefStore.getState().setPreferredMode('2d');
                navigatePortal('/');
              }}
              className="cursor-pointer rounded-full bg-white/80 px-4 py-1.5 text-xs underline-offset-2 shadow-xs hover:underline"
            >
              先返回 2D 版
            </button>
          </div>
        }
      >
        <StudioPage />
      </Suspense>
    );
  }

  return <App />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <RootRouter />
    </ErrorBoundary>
  </StrictMode>,
);
