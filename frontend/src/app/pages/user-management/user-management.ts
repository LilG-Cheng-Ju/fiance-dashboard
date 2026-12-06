import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { FriendCodeManagementModalComponent } from '../../components/modals/friend-code-management';
import { UserRole } from '../../core/models/user.model';
import { ModalService } from '../../core/services/modal.service';
import { AuthStore } from '../../core/store/auth.store';
import { UserManagementStore } from '../../core/store/user-management.store';

@Component({
  selector: 'app-user-management',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe],
  providers: [UserManagementStore],
  templateUrl: './user-management.html',
  styleUrls: ['./user-management.scss'],
})
export class UserManagementComponent implements OnInit {
  readonly store = inject(UserManagementStore);
  readonly authStore = inject(AuthStore);
  private router = inject(Router);
  private modalService = inject(ModalService);

  UserRole = UserRole;
  roles = Object.values(UserRole);
  editingUid = signal<string | null>(null);

  ngOnInit(): void {
    this.store.loadUsers();
  }

  onRefresh(): void {
    this.store.refresh();
  }

  goBack(): void {
    this.router.navigate(['/dashboard']);
  }

  openFriendCodeModal(): void {
    this.modalService.open(FriendCodeManagementModalComponent);
  }

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setSearchQuery(input.value);
  }

  startEdit(uid: string): void {
    this.editingUid.set(uid);
  }

  cancelEdit(): void {
    this.editingUid.set(null);
  }

  saveRole(uid: string, selectElem: HTMLSelectElement): void {
    const newRole = selectElem.value as UserRole;

    if (confirm(`Are you sure you want to change this user's role to ${newRole}?`)) {
      this.store.updateUserRole({ uid, role: newRole });
    }
    this.editingUid.set(null);
  }

  onDeleteUser(uid: string, email: string): void {
    const confirmed = confirm(
      `Are you sure you want to delete user ${email}? This action cannot be undone.`,
    );

    if (confirmed) {
      this.store.deleteUser(uid);
    }
  }

  canEdit(targetUserRole: UserRole): boolean {
    const myRole = this.authStore.role();

    if (myRole === UserRole.OWNER) return true;
    if (myRole === UserRole.ADMIN) {
      return targetUserRole !== UserRole.OWNER && targetUserRole !== UserRole.ADMIN;
    }
    return false;
  }

  isMe(uid: string): boolean {
    return this.authStore.user()?.uid === uid;
  }

  getUserStatus(lastLoginStr?: string, createdStr?: string): 'Active' | 'Inactive' | 'New' {
    if (!lastLoginStr) return 'New';

    const lastLogin = new Date(lastLoginStr).getTime();
    const created = new Date(createdStr!).getTime();
    const now = Date.now();
    const daysSinceLogin = (now - lastLogin) / (1000 * 60 * 60 * 24);
    const daysSinceCreated = (now - created) / (1000 * 60 * 60 * 24);

    if (daysSinceCreated < 7 && daysSinceLogin < 7) return 'New';
    if (daysSinceLogin > 30) return 'Inactive';
    return 'Active';
  }
}
