import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, SlicePipe } from '@angular/common';
import { Router } from '@angular/router';
import { FriendCodeManagementModalComponent } from '../../components/modals/friend-code-management';
import { User, UserRole } from '../../core/models/user.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { AuthStore } from '../../core/store/auth.store';
import { UserManagementStore, UserSortColumn } from '../../core/store/user-management.store';
import { getUserRoleLabel } from '../../core/utils/format.utils';

@Component({
  selector: 'app-user-management',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, SlicePipe],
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

  async onToggleUserStatus(user: User): Promise<void> {
    if (!this.canToggleStatus(user) || this.store.updatingStatusUid() === user.uid) {
      return;
    }

    const nextIsActive = !user.is_active;
    const accepted = await this.confirmDialog.openConfirm(
      nextIsActive
        ? {
            title: '重新啟用使用者帳號',
            message: `確定要重新啟用「${user.email}」的帳號嗎？啟用後該使用者將可再次登入並存取系統。`,
            confirmText: '確認啟用',
            cancelText: '取消',
            tone: 'primary',
          }
        : {
            title: '停用使用者帳號',
            message: `確定要停用「${user.email}」的帳號嗎？停用後該使用者將無法存取系統，且所有已授權的 OAuth 連線將立即撤銷。`,
            confirmText: '確認停用',
            cancelText: '取消',
            tone: 'danger',
          },
    );

    if (accepted) {
      this.store.updateUserStatus({ uid: user.uid, isActive: nextIsActive });
    }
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

  canToggleStatus(targetUser: Pick<User, 'uid' | 'role'>): boolean {
    if (this.isMe(targetUser.uid)) {
      return false;
    }
    return this.canEdit(targetUser.role);
  }

  hasRowActions(targetUser: Pick<User, 'uid' | 'role'>): boolean {
    return this.canToggleStatus(targetUser) || (this.authStore.isOwner() && !this.isMe(targetUser.uid));
  }

  isMe(uid: string): boolean {
    return this.authStore.user()?.uid === uid;
  }

  getUserStatus(user: Pick<User, 'is_active'>): { key: 'active' | 'deactivated'; label: string } {
    if (!user.is_active) {
      return { key: 'deactivated', label: '已停用' };
    }
    return { key: 'active', label: '啟用中' };
  }
}
