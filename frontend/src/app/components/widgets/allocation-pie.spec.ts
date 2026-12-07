import { TestBed } from '@angular/core/testing';
import { provideEchartsCore } from 'ngx-echarts';
import { vi } from 'vitest';
import { SettingsStore } from '../../core/store/settings.store';
import { AllocationPieComponent } from './allocation-pie';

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

describe('AllocationPieComponent', () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver;
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    delete document.documentElement.dataset['market'];
    TestBed.configureTestingModule({
      imports: [AllocationPieComponent],
      providers: [provideEchartsCore({ echarts: () => Promise.resolve(makeEchartsStub()) })],
    });
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('renders empty state when data is empty and computes chart options and summary table rows when populated', () => {
    const fixture = TestBed.createComponent(AllocationPieComponent);
    fixture.componentRef.setInput('data', []);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.empty-text')?.textContent?.trim()).toBe('尚無可用於配置分析的資產');

    fixture.componentRef.setInput('data', [
      { name: '股票', value: 75000, color: '#0F284E' },
      { name: '現金', value: 25000, color: '#64748B' },
    ]);
    fixture.componentRef.setInput('baseCurrency', 'TWD');
    fixture.componentRef.setInput('tableId', 'widget-table-PIE_ASSET');
    fixture.detectChanges();

    const options = fixture.componentInstance.chartOptions();
    expect(options.series).toBeDefined();
    expect(fixture.componentInstance.tableRows()).toEqual([
      expect.objectContaining({ name: '股票', percentText: '75.0%', color: '#0F284E' }),
      expect.objectContaining({ name: '現金', percentText: '25.0%', color: '#64748B' }),
    ]);

    expect(host.querySelector('.table-actions')).toBeNull();
    expect(host.querySelector('.table-toggle-btn')).toBeNull();

    const tableWrap = host.querySelector('#widget-table-PIE_ASSET');
    expect(tableWrap?.classList.contains('sr-only')).toBe(true);

    fixture.componentRef.setInput('showTable', true);
    fixture.detectChanges();
    expect(tableWrap?.classList.contains('sr-only')).toBe(false);
  });

  it('masks amounts in tooltip formatter and summary table while retaining percentages in privacyMode', () => {
    const settings = TestBed.inject(SettingsStore);
    settings.setTheme('dark');

    const fixture = TestBed.createComponent(AllocationPieComponent);
    fixture.componentRef.setInput('data', [
      { name: '股票', value: 80000 },
      { name: '現金', value: 20000 },
    ]);
    fixture.componentRef.setInput('privacyMode', true);
    fixture.detectChanges();

    const rows = fixture.componentInstance.tableRows();
    expect(rows[0].formattedValue).toBe('已隱藏');
    expect(rows[0].percentText).toBe('80.0%');

    const tooltip = fixture.componentInstance.chartOptions().tooltip as {
      formatter?: (params: unknown) => string;
    };
    const rendered = tooltip.formatter?.({
      name: '股票',
      value: 80000,
      percent: 80,
      marker: '<span></span>',
    });
    expect(rendered).toContain('金額已隱藏');
    expect(rendered).toContain('80.0%');
    expect(rendered).not.toContain('80,000');
  });
});
