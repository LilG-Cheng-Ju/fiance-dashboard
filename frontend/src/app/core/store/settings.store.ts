import {
  patchState,
  signalStore,
  watchState,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';

export interface AppSettings {
  baseCurrency: string;
  showOriginalCurrency: boolean;
  privacyMode: boolean;
  theme: 'light' | 'dark';
  autoFillExchangeRate: boolean;
  widgetsCollapsed: boolean;
  trendChartCollapsed: boolean;
}

const defaultSettings: AppSettings = {
  baseCurrency: 'TWD',
  showOriginalCurrency: true,
  privacyMode: false,
  theme: 'light',
  autoFillExchangeRate: true,
  widgetsCollapsed: false,
  trendChartCollapsed: false,
};

const STORAGE_KEY = 'app_settings';

export const SettingsStore = signalStore(
  { providedIn: 'root' },

  withState<AppSettings>(defaultSettings),

  withMethods((store) => ({
    updateSettings(partialSettings: Partial<AppSettings>): void {
      patchState(store, partialSettings);
    },

    togglePrivacyMode(): void {
      patchState(store, (state) => ({ privacyMode: !state.privacyMode }));
    },

    toggleWidgetsCollapsed(): void {
      patchState(store, (state) => ({ widgetsCollapsed: !state.widgetsCollapsed }));
    },

    toggleTrendChartCollapsed(): void {
      patchState(store, (state) => ({ trendChartCollapsed: !state.trendChartCollapsed }));
    },
  })),

  withHooks({
    onInit(store) {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as Partial<AppSettings>;
          // Merge with defaults so newly introduced setting keys always initialize safely.
          patchState(store, { ...defaultSettings, ...parsed });
        } catch (error: unknown) {
          console.error('[SettingsStore] Failed to parse local storage settings', error);
        }
      }

      watchState(store, (state) => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      });
    },
  }),
);