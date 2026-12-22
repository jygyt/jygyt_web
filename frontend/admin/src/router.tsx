import {
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from '@tanstack/react-router';
import { AdminShell } from '@/components/layout/AdminShell';
import { adminApi, type UserProfile } from '@/lib/api';
import { DashboardPage } from '@/pages/DashboardPage';
import { GroupsPage } from '@/pages/GroupsPage';
import { LoginPage } from '@/pages/LoginPage';
import { MediaPage } from '@/pages/MediaPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { SitesPage } from '@/pages/SitesPage';
import { SnapshotsPage } from '@/pages/SnapshotsPage';
import { SoftwarePage } from '@/pages/SoftwarePage';

const rootRoute = createRootRoute({
  component: () => <Outlet />,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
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
  beforeLoad: async (): Promise<{ user: UserProfile }> => {
    const user = await adminApi.me();
    if (!user) {
      throw redirect({ to: '/login' });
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
