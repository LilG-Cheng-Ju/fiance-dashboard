import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { APP_VERSION } from '../../core/config/app-version';
import { UserProfile, UserRole } from '../../core/models/user.model';
import { ModalService } from '../../core/services/modal.service';
import { ReleaseNotesService } from '../../core/services/release-notes.service';
import { AuthStore } from '../../core/store/auth.store';
import { FriendCodePromptComponent } from '../modals/friend-code-prompt';
import { ReleaseNotesModalComponent } from '../modals/release-notes-modal';
import { SettingsModalComponent } from '../modals/settings-modal';

@Component({
  selector: 'app-user-menu',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './user-menu.html',
  styleUrls: ['./user-menu.scss'],
})
export class UserMenuComponent {
  private modalService = inject(ModalService);
  private router = inject(Router);
  readonly authStore = inject(AuthStore);
  readonly releaseNotes = inject(ReleaseNotesService);

  user = input<UserProfile | null>(null);
  logout = output<void>();

  isOpen = signal(false);
  appVersion = APP_VERSION;

  displayVersion = computed(() => this.appVersion.split('-')[0]);

  versionLabel = computed(() => {
    const parts = this.appVersion.split('-');
    return parts.length > 1 ? parts[1] : null;
  });

  userInitial = computed(() => {
    const u = this.user();
    return u?.email?.charAt(0)?.toUpperCase() || 'U';
  });

  roleLabel = computed(() => {
    switch (this.authStore.role()) {
      case UserRole.OWNER:
        return '擁有者';
      case UserRole.ADMIN:
        return '管理員';
      case UserRole.FRIEND:
        return '小G之友';
      case UserRole.PAID:
        return 'Pro 會員';
      default:
        return '一般會員';
    }
  });

  toggleMenu(): void {
    this.isOpen.update((v) => !v);
  }

  closeMenu(): void {
    this.isOpen.set(false);
  }

  onLogout(): void {
    this.logout.emit();
    this.closeMenu();
  }

  onSettings(): void {
    this.modalService.open(SettingsModalComponent);
    this.closeMenu();
  }

  onReleaseNotes(): void {
    this.modalService.open(ReleaseNotesModalComponent);
    this.closeMenu();
  }

  onAdminPanel(): void {
    this.router.navigate(['/admin/users']);
    this.closeMenu();
  }

  onRedeemCode(): void {
    this.modalService.open(FriendCodePromptComponent);
    this.closeMenu();
  }
}
