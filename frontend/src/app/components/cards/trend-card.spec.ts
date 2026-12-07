import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SettingsStore } from '../../core/store/settings.store';
import { TrendCardComponent } from './trend-card';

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

describe('TrendCardComponent', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    document.documentElement.classList.remove('theme-switching');
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    delete document.documentElement.dataset['theme'];
    document.documentElement.classList.remove('theme-switching');
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('reactively updates NET_WORTH chip color when resolvedTheme changes under system preference', () => {
    const mockMql = createMockMatchMedia(false);
    window.matchMedia = (() => mockMql) as unknown as typeof window.matchMedia;

    TestBed.configureTestingModule({
      imports: [TrendCardComponent],
    });

    const store = TestBed.inject(SettingsStore);
    const fixture: ComponentFixture<TrendCardComponent> =
      TestBed.createComponent(TrendCardComponent);
    fixture.componentRef.setInput('dates', []);
    fixture.componentRef.setInput('series', []);
    fixture.componentRef.setInput('timeRange', '1M');
    fixture.componentRef.setInput('visibleSeries', ['NET_WORTH']);
    fixture.detectChanges();

    expect(store.theme()).toBe('system');
    expect(store.resolvedTheme()).toBe('light');
    expect(fixture.componentInstance.getChipColor('NET_WORTH')).toBe('#0F284E');

    mockMql.dispatchChange(true);
    TestBed.flushEffects();
    fixture.detectChanges();

    expect(store.theme()).toBe('system');
    expect(store.resolvedTheme()).toBe('dark');
    expect(fixture.componentInstance.getChipColor('NET_WORTH')).toBe('#E2EBF6');
  });
});
