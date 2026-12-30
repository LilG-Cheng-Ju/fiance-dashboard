import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideEchartsCore } from 'ngx-echarts';
import { vi } from 'vitest';
import { SettingsStore } from '../../core/store/settings.store';
import { formatCurrencyAmount } from '../../core/utils/format.utils';
import { TrendSeriesItem } from '../../core/utils/snapshot-chart.utils';
import { TrendCardComponent } from './trend-card';

function makeEchartsStub() {
  const instance = {
    setOption: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
    showLoading: vi.fn(),
    hideLoading: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  };
  return {
    init: vi.fn(() => instance),
  };
}

function makeNetWorthSeries(data: number[]): TrendSeriesItem {
  return {
    seriesType: 'NET_WORTH',
    name: '總資產',
    type: 'line',
    smooth: true,
    showSymbol: false,
    symbol: 'circle',
    yAxisIndex: 0,
    data,
    itemStyle: { color: '#0F284E' },
    lineStyle: { width: 2.5, type: 'solid' },
  };
}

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
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver;
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    document.documentElement.classList.remove('theme-switching');
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    globalThis.ResizeObserver = originalResizeObserver;
    delete document.documentElement.dataset['theme'];
    document.documentElement.classList.remove('theme-switching');
    localStorage.clear();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('reactively updates NET_WORTH chip color when resolvedTheme changes under system preference', () => {
    const mockMql = createMockMatchMedia(false);
    window.matchMedia = (() => mockMql) as unknown as typeof window.matchMedia;

    TestBed.configureTestingModule({
      imports: [TrendCardComponent],
      providers: [provideEchartsCore({ echarts: () => Promise.resolve(makeEchartsStub()) })],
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

  it('locks trend chart currency to TWD and shows explicit notice when baseCurrency is non-TWD', () => {
    TestBed.configureTestingModule({
      imports: [TrendCardComponent],
      providers: [provideEchartsCore({ echarts: () => Promise.resolve(makeEchartsStub()) })],
    });

    const store = TestBed.inject(SettingsStore);
    store.updateSettings({ baseCurrency: 'USD' });

    const fixture = TestBed.createComponent(TrendCardComponent);
    fixture.componentRef.setInput('dates', ['2026-12-01', '2026-12-02']);
    fixture.componentRef.setInput('series', [makeNetWorthSeries([100000, 125000])]);
    fixture.componentRef.setInput('timeRange', '1W');
    fixture.componentRef.setInput('visibleSeries', ['NET_WORTH']);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.snapshotCurrency).toBe('TWD');
    expect(fixture.componentInstance.isNonTwdBaseCurrency()).toBe(true);
    expect(host.querySelector('.currency-badge.notice')?.textContent?.trim()).toContain(
      '歷史快照固定以 TWD 計價',
    );

    const expectedTwd = formatCurrencyAmount(125000, 'TWD');
    const wrongUsd = formatCurrencyAmount(125000, 'USD');
    const summaryText = host.querySelector('.summary-value')?.textContent?.trim() ?? '';
    expect(summaryText).toBe(expectedTwd);
    expect(summaryText).not.toBe(wrongUsd);
    expect(summaryText).not.toContain('US');

    store.updateSettings({ baseCurrency: 'TWD' });
    fixture.detectChanges();
    expect(fixture.componentInstance.isNonTwdBaseCurrency()).toBe(false);
    expect(host.querySelector('.currency-badge.notice')).toBeNull();
    expect(host.querySelector('.currency-badge')?.textContent?.trim()).toBe('TWD');
  });
});
