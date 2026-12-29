import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ModalService } from '../../core/services/modal.service';
import { ThemeService } from '../../core/services/theme.service';
import { SettingsStore } from '../../core/store/settings.store';
import { PatManagementModalComponent } from './pat-management-modal';
import { SettingsModalComponent } from './settings-modal';

describe('SettingsModalComponent', () => {
  let modalServiceMock: {
    open: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    delete document.documentElement.dataset['market'];

    modalServiceMock = {
      open: vi.fn(),
      close: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [SettingsModalComponent],
      providers: [
        { provide: ModalService, useValue: modalServiceMock },
        ThemeService,
        SettingsStore,
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('renders 3-way sliding theme segmented buttons with aria-pressed and switches light/dark/system', () => {
    const fixture = TestBed.createComponent(SettingsModalComponent);
    const themeService = TestBed.inject(ThemeService);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const themeTrack = host.querySelector<HTMLElement>('.theme-segmented')!;
    const themeButtons = Array.from(
      themeTrack.querySelectorAll<HTMLButtonElement>('.theme-option'),
    );
    expect(themeButtons.map((b) => b.textContent?.trim())).toEqual([
      expect.stringContaining('淺色'),
      expect.stringContaining('深色'),
      expect.stringContaining('跟隨系統'),
    ]);
    expect(themeButtons[2].getAttribute('aria-pressed')).toBe('true');
    expect(themeTrack.style.getPropertyValue('--seg-index')).toBe('2');

    themeButtons[1].click();
    fixture.detectChanges();
    expect(themeService.preference()).toBe('dark');
    expect(themeButtons[1].getAttribute('aria-pressed')).toBe('true');
    expect(themeButtons[2].getAttribute('aria-pressed')).toBe('false');
    expect(themeTrack.style.getPropertyValue('--seg-index')).toBe('1');

    themeButtons[0].click();
    fixture.detectChanges();
    expect(themeService.preference()).toBe('light');
    expect(themeButtons[0].getAttribute('aria-pressed')).toBe('true');
    expect(themeTrack.style.getPropertyValue('--seg-index')).toBe('0');
  });

  it('switches market convention via 2-way sliding segmented control and opens AI Connections modal', () => {
    const fixture = TestBed.createComponent(SettingsModalComponent);
    const settingsStore = TestBed.inject(SettingsStore);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const marketTrack = host.querySelector<HTMLElement>('#setting-market-convention')!;
    const marketButtons = Array.from(
      marketTrack.querySelectorAll<HTMLButtonElement>('.market-option'),
    );
    expect(marketButtons.map((b) => b.textContent?.trim())).toEqual([
      '台股（紅漲綠跌）',
      '美股（綠漲紅跌）',
    ]);
    expect(marketButtons[0].getAttribute('aria-pressed')).toBe('true');
    expect(marketTrack.style.getPropertyValue('--seg-index')).toBe('0');
    expect(host.querySelector('.polarity-preview')).not.toBeNull();

    marketButtons[1].click();
    fixture.detectChanges();
    expect(settingsStore.marketConvention()).toBe('us');
    expect(marketButtons[1].getAttribute('aria-pressed')).toBe('true');
    expect(marketTrack.style.getPropertyValue('--seg-index')).toBe('1');

    host.querySelector<HTMLButtonElement>('#setting-pat-btn')?.click();
    expect(modalServiceMock.open).toHaveBeenCalledWith(
      PatManagementModalComponent,
      undefined,
      { ariaLabel: 'AI 連線' },
    );
  });
});
