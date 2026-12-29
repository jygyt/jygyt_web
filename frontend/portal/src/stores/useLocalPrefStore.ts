import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type NetworkMode = 'public' | 'intranet';
export type ViewModePreference = '2d' | '3d' | null;

interface LocalPrefState {
  preferredMode: ViewModePreference;
  minimalMode: boolean;
  networkMode: NetworkMode;
  selectedEngineId: string | null;
  wallpaperOverride: string | null;
  blurOverride: number | null;
  maskOpacityOverride: number | null;
  showSecondsOverride: boolean | null;
  showLunarOverride: boolean | null;
  searchHistory: string[];
  setPreferredMode: (mode: ViewModePreference) => void;
  toggleMinimalMode: () => void;
  setMinimalMode: (v: boolean) => void;
  toggleNetworkMode: () => NetworkMode;
  setSelectedEngineId: (id: string) => void;
  setWallpaperOverride: (url: string | null) => void;
  setBlurOverride: (v: number | null) => void;
  setMaskOpacityOverride: (v: number | null) => void;
  setShowSecondsOverride: (v: boolean | null) => void;
  setShowLunarOverride: (v: boolean | null) => void;
  addSearchHistory: (q: string) => void;
  clearSearchHistory: () => void;
  resetOverrides: () => void;
}

export const useLocalPrefStore = create<LocalPrefState>()(
  persist(
    (set, get) => ({
      preferredMode: null,
      minimalMode: false,
      networkMode: 'public',
      selectedEngineId: null,
      wallpaperOverride: null,
      blurOverride: null,
      maskOpacityOverride: null,
      showSecondsOverride: null,
      showLunarOverride: null,
      searchHistory: [],
      setPreferredMode: (preferredMode) => set({ preferredMode }),
      toggleMinimalMode: () => set((s) => ({ minimalMode: !s.minimalMode })),
      setMinimalMode: (minimalMode) => set({ minimalMode }),
      toggleNetworkMode: () => {
        const next: NetworkMode = get().networkMode === 'public' ? 'intranet' : 'public';
        set({ networkMode: next });
        return next;
      },
      setSelectedEngineId: (selectedEngineId) => set({ selectedEngineId }),
      setWallpaperOverride: (wallpaperOverride) => set({ wallpaperOverride }),
      setBlurOverride: (blurOverride) => set({ blurOverride }),
      setMaskOpacityOverride: (maskOpacityOverride) => set({ maskOpacityOverride }),
      setShowSecondsOverride: (showSecondsOverride) => set({ showSecondsOverride }),
      setShowLunarOverride: (showLunarOverride) => set({ showLunarOverride }),
      addSearchHistory: (q) => {
        const clean = q.trim();
        if (!clean) return;
        set((s) => ({
          searchHistory: [clean, ...s.searchHistory.filter((item) => item !== clean)].slice(0, 8),
        }));
      },
      clearSearchHistory: () => set({ searchHistory: [] }),
      resetOverrides: () =>
        set({
          wallpaperOverride: null,
          blurOverride: null,
          maskOpacityOverride: null,
          showSecondsOverride: null,
          showLunarOverride: null,
        }),
    }),
    {
      name: 'nav-portal-prefs-v1',
    },
  ),
);
