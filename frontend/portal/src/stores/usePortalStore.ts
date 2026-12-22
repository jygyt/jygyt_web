import { create } from 'zustand';
import { fetchBootstrap } from '@/api/public';
import type { NavGroup, NavSite, PortalSettings, SoftwareApp } from '@/types/portal';

export type ActiveNavView = number | 'all' | 'software';

interface PortalState {
  loading: boolean;
  error: string | null;
  settings: PortalSettings;
  groups: NavGroup[];
  sites: NavSite[];
  software: SoftwareApp[];
  activeGroupId: ActiveNavView;
  load: () => Promise<void>;
  setActiveGroupId: (id: ActiveNavView) => void;
}

export const usePortalStore = create<PortalState>((set) => ({
  loading: true,
  error: null,
  settings: {},
  groups: [],
  sites: [],
  software: [],
  activeGroupId: 'all',
  load: async () => {
    set({ loading: true, error: null });
    try {
      const data = await fetchBootstrap();
      if (data.settings.site_profile?.title) {
        document.title = data.settings.site_profile.title;
      }
      set({
        loading: false,
        settings: data.settings,
        groups: data.groups,
        sites: data.sites,
        software: data.software ?? [],
      });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : '加载失败，请稍后重试',
      });
    }
  },
  setActiveGroupId: (activeGroupId) => set({ activeGroupId }),
}));
