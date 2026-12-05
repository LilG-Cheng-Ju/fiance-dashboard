import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { UserProfile, UserRole } from '../../core/models/user.model';
import { ModalService } from '../../core/services/modal.service';
import { AuthStore } from '../../core/store/auth.store';
import { FriendCodePromptComponent } from '../modals/friend-code-prompt';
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

  user = input<UserProfile | null>(null);
  logout = output<void>();

  isOpen = signal(false);
  appVersion = environment.appVersion;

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

  onAdminPanel(): void {
    this.router.navigate(['/admin/users']);
    this.closeMenu();
  }

  onRedeemCode(): void {
    this.modalService.open(FriendCodePromptComponent);
    this.closeMenu();
  }
}
