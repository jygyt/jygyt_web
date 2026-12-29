import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { App } from './App';
import './index.css';

const Studio = lazy(() => import('./Studio'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {['/3d', '/3d/'].includes(location.pathname) ? (
        <Suspense fallback={<a href="/">正在加载工作室… 返回 2D</a>}><Studio /></Suspense>
      ) : <App />}
    </ErrorBoundary>
  </StrictMode>,
);
