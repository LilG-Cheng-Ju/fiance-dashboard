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

  it('renders 3-way theme segmented buttons with aria-pressed and switches light/dark/system', () => {
    const fixture = TestBed.createComponent(SettingsModalComponent);
    const themeService = TestBed.inject(ThemeService);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const themeButtons = Array.from(
      host.querySelectorAll<HTMLButtonElement>('.theme-segmented .theme-option'),
    );
    expect(themeButtons.map((b) => b.textContent?.trim())).toEqual([
      expect.stringContaining('淺色'),
      expect.stringContaining('深色'),
      expect.stringContaining('跟隨系統'),
    ]);
    expect(themeButtons[2].getAttribute('aria-pressed')).toBe('true');

    themeButtons[1].click();
    fixture.detectChanges();
    expect(themeService.preference()).toBe('dark');
    expect(themeButtons[1].getAttribute('aria-pressed')).toBe('true');
    expect(themeButtons[2].getAttribute('aria-pressed')).toBe('false');

    themeButtons[0].click();
    fixture.detectChanges();
    expect(themeService.preference()).toBe('light');
    expect(themeButtons[0].getAttribute('aria-pressed')).toBe('true');
  });

  it('updates currency/market settings and opens PatManagementModal', () => {
    const fixture = TestBed.createComponent(SettingsModalComponent);
    const settingsStore = TestBed.inject(SettingsStore);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const marketSelect = host.querySelector<HTMLSelectElement>('#setting-market-convention')!;
    marketSelect.value = 'us';
    marketSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(settingsStore.marketConvention()).toBe('us');

    host.querySelector<HTMLButtonElement>('#setting-pat-btn')?.click();
    expect(modalServiceMock.open).toHaveBeenCalledWith(
      PatManagementModalComponent,
      undefined,
      { ariaLabel: '個人存取權杖管理' },
    );
  });
});
