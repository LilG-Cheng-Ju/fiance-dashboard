import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, SlicePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { FriendCodeManagementModalComponent } from '../../components/modals/friend-code-management';
import { UserRole } from '../../core/models/user.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { AuthStore } from '../../core/store/auth.store';
import { UserManagementStore, UserSortColumn } from '../../core/store/user-management.store';
import { getUserRoleLabel } from '../../core/utils/format.utils';

@Component({
  selector: 'app-user-management',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DatePipe, SlicePipe],
  providers: [UserManagementStore],
  templateUrl: './user-management.html',
  styleUrls: ['./user-management.scss'],
})
export class UserManagementComponent implements OnInit {
  readonly store = inject(UserManagementStore);
  readonly authStore = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly modalService = inject(ModalService);
  private readonly confirmDialog = inject(ConfirmDialogService);

  readonly UserRole = UserRole;
  readonly roles = Object.values(UserRole);
  readonly editingUid = signal<string | null>(null);
  readonly getRoleLabel = getUserRoleLabel;

  ngOnInit(): void {
    this.store.loadUsers();
  }

  onRefresh(): void {
    this.store.refresh();
  }

  goBack(): void {
    void this.router.navigate(['/dashboard']);
  }

  openFriendCodeModal(): void {
    this.modalService.open(FriendCodeManagementModalComponent);
  }

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setSearchQuery(input.value);
  }

  clearFilters(): void {
    this.store.setSearchQuery('');
    this.store.setFilterRole(null);
  }

  getAriaSort(column: UserSortColumn): 'ascending' | 'descending' | 'none' {
    if (this.store.sortBy() !== column) {
      return 'none';
    }
    return this.store.sortOrder() === 'asc' ? 'ascending' : 'descending';
  }

  startEdit(uid: string): void {
    this.editingUid.set(uid);
  }

  cancelEdit(): void {
    this.editingUid.set(null);
  }

  async saveRole(uid: string, email: string, selectElem: HTMLSelectElement): Promise<void> {
    const newRole = selectElem.value as UserRole;
    const accepted = await this.confirmDialog.openConfirm({
      title: '變更使用者權限',
      message: `確定要將「${email}」的角色變更為「${getUserRoleLabel(newRole)}」嗎？`,
      confirmText: '確認變更',
      cancelText: '取消',
      tone: 'primary',
    });

    if (accepted) {
      this.store.updateUserRole({ uid, role: newRole });
    }
    this.editingUid.set(null);
  }

  async onDeleteUser(uid: string, email: string): Promise<void> {
    const accepted = await this.confirmDialog.openConfirm({
      title: '刪除使用者',
      message: `確定要刪除使用者「${email}」嗎？此操作無法復原。`,
      confirmText: '確認刪除',
      cancelText: '取消',
      tone: 'danger',
    });

    if (accepted) {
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

  getUserStatus(
    lastLoginStr?: string,
    createdStr?: string,
  ): { key: 'active' | 'inactive' | 'new'; label: string } {
    if (!lastLoginStr) {
      return { key: 'new', label: '新加入' };
    }

    const lastLogin = new Date(lastLoginStr).getTime();
    const created = createdStr ? new Date(createdStr).getTime() : lastLogin;
    const now = Date.now();
    const daysSinceLogin = (now - lastLogin) / (1000 * 60 * 60 * 24);
    const daysSinceCreated = (now - created) / (1000 * 60 * 60 * 24);

    if (daysSinceCreated < 7 && daysSinceLogin < 7) {
      return { key: 'new', label: '新加入' };
    }
    if (daysSinceLogin > 30) {
      return { key: 'inactive', label: '未活躍' };
    }
    return { key: 'active', label: '活躍' };
  }
}
