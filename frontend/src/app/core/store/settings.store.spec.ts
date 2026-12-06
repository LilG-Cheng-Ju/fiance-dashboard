import { TestBed } from '@angular/core/testing';
import { THEME_STORAGE_KEY } from '../services/theme.service';
import { SettingsStore } from './settings.store';

describe('SettingsStore', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.matchMedia = (() => ({
      matches: false,
      media: '(prefers-color-scheme: dark)',
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    delete document.documentElement.dataset['market'];
    document.documentElement.classList.remove('theme-switching');
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('defaults to system theme and tw market convention and syncs document dataset', () => {
    const store = TestBed.inject(SettingsStore);

    expect(store.theme()).toBe('system');
    expect(store.resolvedTheme()).toBe('light');
    expect(store.marketConvention()).toBe('tw');
    expect(document.documentElement.dataset['theme']).toBe('light');
    expect(document.documentElement.dataset['market']).toBe('tw');
  });

  it('updates theme and market convention and persists changes across ThemeService', () => {
    const store = TestBed.inject(SettingsStore);

    store.setTheme('dark');
    expect(store.theme()).toBe('dark');
    expect(store.resolvedTheme()).toBe('dark');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(document.documentElement.classList.contains('theme-switching')).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    store.setMarketConvention('us');
    expect(store.marketConvention()).toBe('us');
    expect(document.documentElement.dataset['market']).toBe('us');

    const stored = JSON.parse(localStorage.getItem('app_settings') ?? '{}') as Record<
      string,
      unknown
    >;
    expect(stored['theme']).toBe('dark');
    expect(stored['marketConvention']).toBe('us');
  });

  it('sanitizes invalid persisted theme or marketConvention values on init', () => {
    localStorage.setItem(
      'app_settings',
      JSON.stringify({ theme: 'neon', marketConvention: 'eu', baseCurrency: 'USD' }),
    );

    const store = TestBed.inject(SettingsStore);

    expect(store.baseCurrency()).toBe('USD');
    expect(store.theme()).toBe('system');
    expect(store.marketConvention()).toBe('tw');
  });
});
