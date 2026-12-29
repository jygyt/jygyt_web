import {
  Link,
  Outlet,
  lazyRouteComponent,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from '@tanstack/react-router';
import { Compass } from 'lucide-react';
import { AdminShell } from '@/components/layout/AdminShell';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/primitives';
import { adminApi, type UserProfile } from '@/lib/api';

const DashboardPage = lazyRouteComponent(() => import('@/pages/DashboardPage'), 'DashboardPage');
const GroupsPage = lazyRouteComponent(() => import('@/pages/GroupsPage'), 'GroupsPage');
const LoginPage = lazyRouteComponent(() => import('@/pages/LoginPage'), 'LoginPage');
const MediaPage = lazyRouteComponent(() => import('@/pages/MediaPage'), 'MediaPage');
const SettingsPage = lazyRouteComponent(() => import('@/pages/SettingsPage'), 'SettingsPage');
const SitesPage = lazyRouteComponent(() => import('@/pages/SitesPage'), 'SitesPage');
const SnapshotsPage = lazyRouteComponent(() => import('@/pages/SnapshotsPage'), 'SnapshotsPage');
const SoftwarePage = lazyRouteComponent(() => import('@/pages/SoftwarePage'), 'SoftwarePage');

function AdminNotFound() {
  return (
    <div className="rounded-lg border border-border bg-card py-12">
      <EmptyState
        icon={<Compass className="size-5" />}
        title="未找到该管理页面"
        description="你访问的后台路由不存在或已被移除。"
        action={
          <Button size="sm" asChild>
            <Link to="/">返回概览仪表盘</Link>
          </Button>
        }
      />
    </div>
  );
}

const rootRoute = createRootRoute({
  component: () => <Outlet />,
  notFoundComponent: AdminNotFound,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    ...(typeof search.redirect === 'string' ? { redirect: search.redirect } : {}),
  }),
  beforeLoad: async () => {
    const user = await adminApi.meCached();
    if (user) {
      throw redirect({ to: '/' });
    }
  },
  component: LoginPage,
});

const authLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_authenticated',
  beforeLoad: async ({ location }): Promise<{ user: UserProfile }> => {
    const user = await adminApi.meCached();
    if (!user) {
      const target = location.href;
      throw redirect({
        to: '/login',
        search: target && target !== '/' && target !== '/admin/' ? { redirect: target } : {},
      });
    }
    return { user };
  },
  component: function AuthenticatedLayout() {
    const { user } = authLayoutRoute.useRouteContext();
    return <AdminShell user={user} />;
  },
  notFoundComponent: AdminNotFound,
});

const dashboardRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/',
  component: DashboardPage,
});

export const sitesRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/sites',
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    ...(typeof search.q === 'string' && search.q.trim() ? { q: search.q.trim() } : {}),
  }),
  component: SitesPage,
});

export const softwareRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/software',
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    ...(typeof search.q === 'string' && search.q.trim() ? { q: search.q.trim() } : {}),
  }),
  component: SoftwarePage,
});

const groupsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/groups',
  component: GroupsPage,
});

const mediaRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/media',
  component: MediaPage,
});

const snapshotsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/snapshots',
  component: SnapshotsPage,
});

export const settingsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/settings',
  validateSearch: (
    search: Record<string, unknown>,
  ): { section?: 'profile' | 'theme' | 'clock' | 'studio3d' | 'health' | 'security' } => {
    const s = search.section;
    if (
      s === 'profile' ||
      s === 'theme' ||
      s === 'clock' ||
      s === 'studio3d' ||
      s === 'health' ||
      s === 'security'
    ) {
      return { section: s };
    }
    return {};
  },
  component: SettingsPage,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  authLayoutRoute.addChildren([
    dashboardRoute,
    sitesRoute,
    softwareRoute,
    groupsRoute,
    mediaRoute,
    snapshotsRoute,
    settingsRoute,
  ]),
]);

export const router = createRouter({
  routeTree,
  basepath: '/admin',
  defaultNotFoundComponent: AdminNotFound,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
