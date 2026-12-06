import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injectable,
  signal,
} from '@angular/core';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'growpilot.theme';
export const LIGHT_THEME_COLOR = '#0F284E';
export const DARK_THEME_COLOR = '#0C1829';

const LEGACY_SETTINGS_KEY = 'app_settings';
const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

/** Manages Light / Dark / System theme state with flash-free DOM & PWA theme-color sync. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private initialized = false;
  private rafA: number | null = null;
  private rafB: number | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly systemDark = signal<boolean>(this.readInitialSystemDark());
  readonly preference = signal<ThemePreference>(this.readStoredPreference());

  readonly resolvedTheme = computed<ResolvedTheme>(() => {
    const pref = this.preference();
    if (pref === 'system') {
      return this.systemDark() ? 'dark' : 'light';
    }
    return pref;
  });

  constructor() {
    effect(() => {
      this.applyThemeToDom(this.resolvedTheme());
    });

    this.destroyRef.onDestroy(() => {
      this.clearSwitchTimers();
    });
  }

  /** Synchronously apply initial theme before first render and listen to OS scheme changes. */
  init(): void {
    if (!this.initialized) {
      this.initialized = true;
      this.attachMediaListener();
    }
    this.applyThemeToDom(this.resolvedTheme());
  }

  /** Persist user preference and update the root dataset without transition flash. */
  setPreference(next: ThemePreference): void {
    const prevResolved = this.resolvedTheme();
    this.preference.set(next);
    this.writeStoredPreference(next);

    const nextResolved = this.resolvedTheme();
    if (nextResolved !== prevResolved) {
      this.suppressTransitionsBriefly();
    }
    this.applyThemeToDom(nextResolved);
  }

  private attachMediaListener(): void {
    const win = this.doc.defaultView;
    if (!win?.matchMedia) {
      return;
    }
    const mq = win.matchMedia(DARK_MEDIA_QUERY);
    this.systemDark.set(mq.matches);

    const onChange = (event: MediaQueryListEvent): void => {
      const prevResolved = this.resolvedTheme();
      this.systemDark.set(event.matches);
      if (this.preference() === 'system' && this.resolvedTheme() !== prevResolved) {
        this.suppressTransitionsBriefly();
        this.applyThemeToDom(this.resolvedTheme());
      }
    };

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      this.destroyRef.onDestroy(() => mq.removeEventListener('change', onChange));
    }
  }

  private applyThemeToDom(theme: ResolvedTheme): void {
    const root = this.doc.documentElement;
    if (root) {
      root.dataset['theme'] = theme;
    }
    const meta = this.doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) {
      meta.content = theme === 'dark' ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
    }
  }

  private suppressTransitionsBriefly(): void {
    const root = this.doc.documentElement;
    if (!root) {
      return;
    }
    this.clearSwitchTimers();
    root.classList.add('theme-switching');

    const cleanup = (): void => {
      root.classList.remove('theme-switching');
      this.clearSwitchTimers();
    };

    const win = this.doc.defaultView;
    if (win && typeof win.requestAnimationFrame === 'function') {
      this.rafA = win.requestAnimationFrame(() => {
        this.rafB = win.requestAnimationFrame(cleanup);
      });
    }
    this.fallbackTimer = setTimeout(cleanup, 80);
  }

  private clearSwitchTimers(): void {
    const win = this.doc.defaultView;
    if (win && typeof win.cancelAnimationFrame === 'function') {
      if (this.rafA !== null) {
        win.cancelAnimationFrame(this.rafA);
      }
      if (this.rafB !== null) {
        win.cancelAnimationFrame(this.rafB);
      }
    }
    this.rafA = null;
    this.rafB = null;
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
  }

  private readInitialSystemDark(): boolean {
    const win = this.doc.defaultView;
    return Boolean(win?.matchMedia?.(DARK_MEDIA_QUERY).matches);
  }

  private readStoredPreference(): ThemePreference {
    try {
      const raw = localStorage.getItem(THEME_STORAGE_KEY);
      if (raw === 'light' || raw === 'dark' || raw === 'system') {
        return raw;
      }
      const legacyRaw = localStorage.getItem(LEGACY_SETTINGS_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as { theme?: unknown };
        if (
          parsed.theme === 'light' ||
          parsed.theme === 'dark' ||
          parsed.theme === 'system'
        ) {
          return parsed.theme;
        }
      }
    } catch {
      // Ignore storage access errors in restricted browsing modes.
    }
    return 'system';
  }

  private writeStoredPreference(pref: ThemePreference): void {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      // Ignore storage access errors in restricted browsing modes.
    }
  }
}
