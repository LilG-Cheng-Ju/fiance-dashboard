import { OverlayContainer, OverlayModule } from '@angular/cdk/overlay';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { User, UserProfile, UserRole } from '../../core/models/user.model';
import { ModalService } from '../../core/services/modal.service';
import { ReleaseNotesService } from '../../core/services/release-notes.service';
import { ThemeService } from '../../core/services/theme.service';
import { AuthStore } from '../../core/store/auth.store';
import { SettingsStore } from '../../core/store/settings.store';
import { UserMenuComponent } from './user-menu';

describe('UserMenuComponent', () => {
  let overlayContainer: OverlayContainer;

  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    delete document.documentElement.dataset['market'];

    const backendUser = signal<User | null>({
      uid: 'uid-1',
      email: 'clement@example.com',
      role: UserRole.USER,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    });

    TestBed.configureTestingModule({
      imports: [OverlayModule, UserMenuComponent],
      providers: [
        provideRouter([]),
        ThemeService,
        SettingsStore,
        { provide: ModalService, useValue: { open: vi.fn(), close: vi.fn() } },
        {
          provide: ReleaseNotesService,
          useValue: { hasUnseenRelease: signal(false) },
        },
        {
          provide: AuthStore,
          useValue: {
            backendUser,
            role: signal<UserRole>(UserRole.USER),
            isAdmin: signal(false),
          },
        },
      ],
    });

    overlayContainer = TestBed.inject(OverlayContainer);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('renders 3-way theme switcher in dropdown and keeps menu open on toggle for live preview', () => {
    const fixture = TestBed.createComponent(UserMenuComponent);
    const themeService = TestBed.inject(ThemeService);
    const settingsStore = TestBed.inject(SettingsStore);

    const profile: UserProfile = {
      uid: 'uid-1',
      email: 'clement@example.com',
      displayName: 'Clement',
      isAnonymous: false,
    };
    fixture.componentRef.setInput('user', profile);
    fixture.detectChanges();

    const trigger = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.avatar-btn',
    )!;
    trigger.click();
    fixture.detectChanges();

    const overlayEl = overlayContainer.getContainerElement();
    const themeGroup = overlayEl.querySelector<HTMLElement>(
      '[role="group"][aria-label="外觀主題"]',
    );
    expect(themeGroup).not.toBeNull();

    const themeButtons = Array.from(
      themeGroup!.querySelectorAll<HTMLButtonElement>('.theme-option'),
    );
    expect(themeButtons.map((btn) => btn.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      expect.stringContaining('淺色'),
      expect.stringContaining('深色'),
      expect.stringContaining('系統'),
    ]);
    expect(themeButtons[2].getAttribute('aria-pressed')).toBe('true');

    themeButtons[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.isOpen()).toBe(true);
    expect(themeService.preference()).toBe('dark');
    expect(settingsStore.theme()).toBe('dark');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(themeButtons[1].getAttribute('aria-pressed')).toBe('true');
    expect(themeButtons[2].getAttribute('aria-pressed')).toBe('false');

    themeButtons[0].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.isOpen()).toBe(true);
    expect(themeService.preference()).toBe('light');
    expect(settingsStore.theme()).toBe('light');
    expect(document.documentElement.dataset['theme']).toBe('light');
    expect(themeButtons[0].getAttribute('aria-pressed')).toBe('true');
  });

  it('supports surface variant styling and stays synchronized with SettingsStore theme updates', () => {
    const fixture = TestBed.createComponent(UserMenuComponent);
    const settingsStore = TestBed.inject(SettingsStore);

    fixture.componentRef.setInput('surface', 'surface');
    fixture.detectChanges();

    const trigger = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.avatar-btn',
    )!;
    expect(trigger.classList.contains('on-surface')).toBe(true);

    trigger.click();
    fixture.detectChanges();

    settingsStore.setTheme('dark');
    fixture.detectChanges();

    const overlayEl = overlayContainer.getContainerElement();
    const themeButtons = Array.from(
      overlayEl.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="外觀主題"] .theme-option'),
    );
    expect(themeButtons[1].getAttribute('aria-pressed')).toBe('true');
    expect(themeButtons[2].getAttribute('aria-pressed')).toBe('false');
  });
});
