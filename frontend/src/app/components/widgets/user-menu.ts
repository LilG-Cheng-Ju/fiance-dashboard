import { CdkMenu, CdkMenuItem } from '@angular/cdk/menu';
import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { APP_VERSION } from '../../core/config/app-version';
import { UserProfile } from '../../core/models/user.model';
import { ModalService } from '../../core/services/modal.service';
import { ReleaseNotesService } from '../../core/services/release-notes.service';
import { ThemePreference, ThemeService } from '../../core/services/theme.service';
import { AuthStore } from '../../core/store/auth.store';
import { getUserRoleLabel } from '../../core/utils/format.utils';
import {
  MENU_OVERLAY_POSITIONS,
  injectMenuCloseScrollStrategy,
  isClickInsideElement,
} from '../../core/utils/overlay-positions.utils';
import { FriendCodePromptComponent } from '../modals/friend-code-prompt';
import { ReleaseNotesModalComponent } from '../modals/release-notes-modal';
import { SettingsModalComponent } from '../modals/settings-modal';

interface UserMenuThemeOption {
  value: ThemePreference;
  label: string;
  icon: string;
}

const THEME_OPTIONS: readonly UserMenuThemeOption[] = [
  { value: 'light', label: '淺色', icon: 'light_mode' },
  { value: 'dark', label: '深色', icon: 'dark_mode' },
  { value: 'system', label: '系統', icon: 'contrast' },
];

@Component({
  selector: 'app-user-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CdkOverlayOrigin, CdkConnectedOverlay, CdkMenu, CdkMenuItem],
  templateUrl: './user-menu.html',
  styleUrls: ['./user-menu.scss'],
})
export class UserMenuComponent {
  private readonly modalService = inject(ModalService);
  private readonly router = inject(Router);
  private readonly avatarBtn = viewChild<ElementRef<HTMLButtonElement>>('avatarBtn');
  private readonly menuRef = viewChild(CdkMenu);

  readonly authStore = inject(AuthStore);
  readonly releaseNotes = inject(ReleaseNotesService);
  readonly themeService = inject(ThemeService);
  readonly themeOptions = THEME_OPTIONS;

  readonly user = input<UserProfile | null>(null);
  readonly surface = input<'topbar' | 'surface'>('topbar');
  readonly logout = output<void>();

  readonly isOpen = signal(false);
  readonly appVersion = APP_VERSION;

  protected readonly overlayPositions = MENU_OVERLAY_POSITIONS;
  protected readonly scrollStrategy = injectMenuCloseScrollStrategy();

  readonly displayVersion = computed(() => this.appVersion.split('-')[0]);

  readonly versionLabel = computed(() => {
    const parts = this.appVersion.split('-');
    return parts.length > 1 ? parts[1] : null;
  });

  readonly userInitial = computed(() => {
    const u = this.user();
    const label = u?.displayName || u?.email || 'U';
    return label.trim().charAt(0).toUpperCase() || 'U';
  });

  readonly roleLabel = computed(() => getUserRoleLabel(this.authStore.role()));

  readonly themeIndex = computed(() => {
    const idx = this.themeOptions.findIndex((o) => o.value === this.themeService.preference());
    return idx >= 0 ? idx : 0;
  });

  toggleMenu(event?: Event): void {
    event?.stopPropagation();
    this.isOpen.update((v) => !v);
  }

  closeMenu(restoreFocus = false): void {
    if (!this.isOpen()) {
      return;
    }
    this.isOpen.set(false);
    if (restoreFocus) {
      const btn = this.avatarBtn()?.nativeElement;
      if (btn && btn.isConnected) {
        queueMicrotask(() => btn.focus());
      }
    }
  }

  protected onOverlayAttach(): void {
    queueMicrotask(() => {
      this.menuRef()?.focusFirstItem('keyboard');
    });
  }

  protected onOutsideClick(event: MouseEvent): void {
    if (!isClickInsideElement(event, this.avatarBtn()?.nativeElement)) {
      this.closeMenu(false);
    }
  }

  protected onOverlayKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeMenu(true);
    }
  }

  onSelectTheme(pref: ThemePreference, event: Event): void {
    event.stopPropagation();
    this.themeService.setPreference(pref);
  }

  onLogout(): void {
    this.closeMenu(false);
    this.logout.emit();
  }

  onSettings(): void {
    this.focusAvatarAndClose();
    this.modalService.open(SettingsModalComponent, undefined, { ariaLabel: '系統設定' });
  }

  onReleaseNotes(): void {
    this.focusAvatarAndClose();
    this.modalService.open(ReleaseNotesModalComponent, undefined, { ariaLabel: '版本更新紀錄' });
  }

  onAdminPanel(): void {
    this.closeMenu(false);
    void this.router.navigate(['/admin/users']);
  }

  onRedeemCode(): void {
    this.focusAvatarAndClose();
    this.modalService.open(FriendCodePromptComponent, undefined, { ariaLabel: '兌換小G之友序號' });
  }

  private focusAvatarAndClose(): void {
    this.closeMenu(false);
    const btn = this.avatarBtn()?.nativeElement;
    if (btn && btn.isConnected) {
      btn.focus();
    }
  }
}
