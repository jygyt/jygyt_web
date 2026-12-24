import {
  Outlet,
  lazyRouteComponent,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from '@tanstack/react-router';
import { AdminShell } from '@/components/layout/AdminShell';
import { adminApi, type UserProfile } from '@/lib/api';

const DashboardPage = lazyRouteComponent(() => import('@/pages/DashboardPage'), 'DashboardPage');
const GroupsPage = lazyRouteComponent(() => import('@/pages/GroupsPage'), 'GroupsPage');
const LoginPage = lazyRouteComponent(() => import('@/pages/LoginPage'), 'LoginPage');
const MediaPage = lazyRouteComponent(() => import('@/pages/MediaPage'), 'MediaPage');
const SettingsPage = lazyRouteComponent(() => import('@/pages/SettingsPage'), 'SettingsPage');
const SitesPage = lazyRouteComponent(() => import('@/pages/SitesPage'), 'SitesPage');
const SnapshotsPage = lazyRouteComponent(() => import('@/pages/SnapshotsPage'), 'SnapshotsPage');
const SoftwarePage = lazyRouteComponent(() => import('@/pages/SoftwarePage'), 'SoftwarePage');

const rootRoute = createRootRoute({
  component: () => <Outlet />,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    ...(typeof search.redirect === 'string' ? { redirect: search.redirect } : {}),
  }),
  beforeLoad: async () => {
    const user = await adminApi.me();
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
    const user = await adminApi.me();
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
});

const dashboardRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/',
  component: DashboardPage,
});

const sitesRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/sites',
  component: SitesPage,
});

const softwareRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/software',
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

const settingsRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: '/settings',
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
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
