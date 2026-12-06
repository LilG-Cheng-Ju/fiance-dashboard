import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import {
  DARK_THEME_COLOR,
  LIGHT_THEME_COLOR,
  THEME_STORAGE_KEY,
  ThemeService,
} from './theme.service';

interface MockMediaQueryList {
  matches: boolean;
  media: string;
  addEventListener: (type: string, listener: (e: MediaQueryListEvent) => void) => void;
  removeEventListener: (type: string, listener: (e: MediaQueryListEvent) => void) => void;
  dispatchChange: (matches: boolean) => void;
}

function createMockMatchMedia(initialMatches: boolean): MockMediaQueryList {
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  const mql: MockMediaQueryList = {
    matches: initialMatches,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
    dispatchChange: (matches: boolean) => {
      mql.matches = matches;
      const event = { matches, media: mql.media } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
  return mql;
}

describe('ThemeService', () => {
  const originalMatchMedia = window.matchMedia;
  let themeMeta: HTMLMetaElement;

  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    document.documentElement.classList.remove('theme-switching');

    themeMeta = document.createElement('meta');
    themeMeta.name = 'theme-color';
    themeMeta.content = LIGHT_THEME_COLOR;
    document.head.appendChild(themeMeta);
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    themeMeta.remove();
    delete document.documentElement.dataset['theme'];
    document.documentElement.classList.remove('theme-switching');
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('defaults to system preference and follows OS light/dark matchMedia changes', () => {
    const mockMql = createMockMatchMedia(false);
    window.matchMedia = (() => mockMql) as unknown as typeof window.matchMedia;

    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    service.init();

    expect(service.preference()).toBe('system');
    expect(service.resolvedTheme()).toBe('light');
    expect(document.documentElement.dataset['theme']).toBe('light');
    expect(themeMeta.content).toBe(LIGHT_THEME_COLOR);

    mockMql.dispatchChange(true);
    TestBed.flushEffects();

    expect(service.resolvedTheme()).toBe('dark');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(themeMeta.content).toBe(DARK_THEME_COLOR);
  });

  it('persists explicit light/dark preference, updates theme-color, and clears theme-switching class', () => {
    vi.useFakeTimers();
    try {
      const mockMql = createMockMatchMedia(false);
      window.matchMedia = (() => mockMql) as unknown as typeof window.matchMedia;

      TestBed.configureTestingModule({});
      const service = TestBed.inject(ThemeService);
      service.init();

      service.setPreference('dark');
      TestBed.flushEffects();

      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
      expect(service.resolvedTheme()).toBe('dark');
      expect(document.documentElement.dataset['theme']).toBe('dark');
      expect(themeMeta.content).toBe(DARK_THEME_COLOR);
      expect(document.documentElement.classList.contains('theme-switching')).toBe(true);

      vi.advanceTimersByTime(100);
      expect(document.documentElement.classList.contains('theme-switching')).toBe(false);

      // OS light-mode change should not override explicit dark preference.
      mockMql.dispatchChange(false);
      expect(service.resolvedTheme()).toBe('dark');

      service.setPreference('light');
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
      expect(service.resolvedTheme()).toBe('light');
      expect(document.documentElement.dataset['theme']).toBe('light');
      expect(themeMeta.content).toBe(LIGHT_THEME_COLOR);
    } finally {
      vi.useRealTimers();
    }
  });

  it('migrates legacy app_settings.theme when growpilot.theme is unset', () => {
    localStorage.setItem('app_settings', JSON.stringify({ theme: 'dark' }));
    const mockMql = createMockMatchMedia(false);
    window.matchMedia = (() => mockMql) as unknown as typeof window.matchMedia;

    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    service.init();

    expect(service.preference()).toBe('dark');
    expect(service.resolvedTheme()).toBe('dark');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(themeMeta.content).toBe(DARK_THEME_COLOR);
  });
});
