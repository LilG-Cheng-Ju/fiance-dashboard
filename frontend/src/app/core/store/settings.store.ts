import {
  patchState,
  signalStore,
  watchState,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';

export type ThemeMode = 'light' | 'dark';
export type MarketConvention = 'tw' | 'us';

export interface AppSettings {
  baseCurrency: string;
  showOriginalCurrency: boolean;
  privacyMode: boolean;
  theme: ThemeMode;
  marketConvention: MarketConvention;
  autoFillExchangeRate: boolean;
  widgetsCollapsed: boolean;
  trendChartCollapsed: boolean;
}

const defaultSettings: AppSettings = {
  baseCurrency: 'TWD',
  showOriginalCurrency: true,
  privacyMode: false,
  theme: 'light',
  marketConvention: 'tw',
  autoFillExchangeRate: true,
  widgetsCollapsed: false,
  trendChartCollapsed: false,
};

const STORAGE_KEY = 'app_settings';

function syncDocumentAttributes(theme: ThemeMode, marketConvention: MarketConvention): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  root.dataset['theme'] = theme;
  root.dataset['market'] = marketConvention;
}

function suppressThemeTransitionBriefly(): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  root.classList.add('theme-switching');

  const cleanup = () => root.classList.remove('theme-switching');
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(cleanup));
  } else {
    setTimeout(cleanup, 0);
  }
}

export const SettingsStore = signalStore(
  { providedIn: 'root' },

  withState<AppSettings>(defaultSettings),

  withMethods((store) => ({
    updateSettings(partialSettings: Partial<AppSettings>): void {
      if (partialSettings.theme && partialSettings.theme !== store.theme()) {
        suppressThemeTransitionBriefly();
      }
      patchState(store, partialSettings);
    },

    setTheme(theme: ThemeMode): void {
      if (store.theme() === theme) {
        return;
      }
      suppressThemeTransitionBriefly();
      patchState(store, { theme });
    },

    setMarketConvention(marketConvention: MarketConvention): void {
      if (store.marketConvention() === marketConvention) {
        return;
      }
      patchState(store, { marketConvention });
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
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as Partial<AppSettings>;
          // Merge with defaults so newly introduced setting keys always initialize safely.
          const merged: AppSettings = {
            ...defaultSettings,
            ...parsed,
            theme: parsed.theme === 'dark' ? 'dark' : 'light',
            marketConvention: parsed.marketConvention === 'us' ? 'us' : 'tw',
          };
          patchState(store, merged);
        } catch (error: unknown) {
          console.error('[SettingsStore] Failed to parse local storage settings', error);
        }
      }

      syncDocumentAttributes(store.theme(), store.marketConvention());

      watchState(store, (state) => {
        syncDocumentAttributes(state.theme, state.marketConvention);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        }
      });
    },
  }),
);
