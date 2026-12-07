import { computed, effect, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  watchState,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { THEME_STORAGE_KEY, ThemePreference, ThemeService } from '../services/theme.service';

export type ThemeMode = ThemePreference;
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
  theme: 'system',
  marketConvention: 'tw',
  autoFillExchangeRate: true,
  widgetsCollapsed: false,
  trendChartCollapsed: false,
};

const STORAGE_KEY = 'app_settings';

function syncMarketAttribute(marketConvention: MarketConvention): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.dataset['market'] = marketConvention;
}

function parseThemePreference(raw: unknown): ThemeMode | null {
  if (raw === 'light' || raw === 'dark' || raw === 'system') {
    return raw;
  }
  return null;
}

export const SettingsStore = signalStore(
  { providedIn: 'root' },

  withState<AppSettings>(defaultSettings),

  withComputed((_store, themeService = inject(ThemeService)) => ({
    resolvedTheme: computed(() => themeService.resolvedTheme()),
  })),

  withMethods((store, themeService = inject(ThemeService)) => ({
    updateSettings(partialSettings: Partial<AppSettings>): void {
      const nextTheme = parseThemePreference(partialSettings.theme);
      if (nextTheme !== null && nextTheme !== themeService.preference()) {
        themeService.setPreference(nextTheme);
      }
      patchState(store, {
        ...partialSettings,
        ...(nextTheme !== null ? { theme: nextTheme } : {}),
      });
    },

    setTheme(theme: ThemeMode): void {
      if (themeService.preference() !== theme) {
        themeService.setPreference(theme);
      }
      if (store.theme() !== theme) {
        patchState(store, { theme });
      }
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
      const themeService = inject(ThemeService);
      themeService.init();

      const hasExplicitThemeKey =
        typeof localStorage !== 'undefined' && localStorage.getItem(THEME_STORAGE_KEY) !== null;
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as Partial<AppSettings>;
          const parsedTheme = parseThemePreference(parsed.theme);
          const resolvedPref =
            hasExplicitThemeKey || parsedTheme === null ? themeService.preference() : parsedTheme;

          if (resolvedPref !== themeService.preference()) {
            themeService.setPreference(resolvedPref);
          }

          const merged: AppSettings = {
            ...defaultSettings,
            ...parsed,
            theme: resolvedPref,
            marketConvention: parsed.marketConvention === 'us' ? 'us' : 'tw',
          };
          patchState(store, merged);
        } catch (error: unknown) {
          console.error('[SettingsStore] Failed to parse local storage settings', error);
        }
      } else {
        patchState(store, { theme: themeService.preference() });
      }

      effect(() => {
        const pref = themeService.preference();
        if (store.theme() !== pref) {
          patchState(store, { theme: pref });
        }
      });

      syncMarketAttribute(store.marketConvention());

      watchState(store, (state) => {
        syncMarketAttribute(state.marketConvention);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        }
      });
    },
  }),
);
