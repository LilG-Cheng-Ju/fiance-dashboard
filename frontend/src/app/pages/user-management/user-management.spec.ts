import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { FriendCodeManagementModalComponent } from '../../components/modals/friend-code-management';
import { User, UserProfile, UserRole } from '../../core/models/user.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { ToastService } from '../../core/services/toast.service';
import { UserService } from '../../core/services/user.service';
import { AuthStore } from '../../core/store/auth.store';
import { UserManagementComponent } from './user-management';

function makeUser(overrides: Partial<User> = {}): User {
  return {
    uid: 'uid-user',
    email: 'member@example.com',
    role: UserRole.USER,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    last_login_at: '2026-12-06T00:00:00Z',
    has_seen_friend_code_prompt: true,
    ...overrides,
  };
}

describe('UserManagementComponent', () => {
  let currentUserSignal: ReturnType<typeof signal<UserProfile | null>>;
  let roleSignal: ReturnType<typeof signal<UserRole>>;
  let isOwnerSignal: ReturnType<typeof signal<boolean>>;
  let userServiceMock: {
    getUsers: ReturnType<typeof vi.fn>;
    updateUserRole: ReturnType<typeof vi.fn>;
    updateUserStatus: ReturnType<typeof vi.fn>;
    deleteUser: ReturnType<typeof vi.fn>;
  };
  let confirmDialogMock: { openConfirm: ReturnType<typeof vi.fn> };
  let modalServiceMock: { open: ReturnType<typeof vi.fn> };
  let toastServiceMock: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    currentUserSignal = signal<UserProfile | null>({
      uid: 'uid-owner',
      email: 'owner@example.com',
      displayName: 'Owner',
      photoURL: '',
      isAnonymous: false,
    });
    roleSignal = signal(UserRole.OWNER);
    isOwnerSignal = signal(true);
    userServiceMock = {
      getUsers: vi.fn(() =>
        of([
          makeUser({ uid: 'uid-owner', email: 'owner@example.com', role: UserRole.OWNER, is_active: true }),
          makeUser({ uid: 'uid-admin', email: 'admin@example.com', role: UserRole.ADMIN, is_active: true }),
          makeUser({ uid: 'uid-user', email: 'member@example.com', role: UserRole.USER, is_active: true }),
          makeUser({ uid: 'uid-deactivated', email: 'disabled@example.com', role: UserRole.USER, is_active: false }),
        ]),
      ),
      updateUserRole: vi.fn((uid: string, role: UserRole) =>
        of(makeUser({ uid, email: 'member@example.com', role })),
      ),
      updateUserStatus: vi.fn((uid: string, isActive: boolean) =>
        of(
          makeUser({
            uid,
            email: uid === 'uid-deactivated' ? 'disabled@example.com' : 'member@example.com',
            is_active: isActive,
          }),
        ),
      ),
      deleteUser: vi.fn(() => of(void 0)),
    };
    confirmDialogMock = { openConfirm: vi.fn().mockResolvedValue(true) };
    modalServiceMock = { open: vi.fn() };
    toastServiceMock = {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [UserManagementComponent],
      providers: [
        { provide: UserService, useValue: userServiceMock },
        { provide: ConfirmDialogService, useValue: confirmDialogMock },
        { provide: ModalService, useValue: modalServiceMock },
        { provide: ToastService, useValue: toastServiceMock },
        { provide: Router, useValue: { navigate: vi.fn() } },
        {
          provide: AuthStore,
          useValue: {
            user: currentUserSignal,
            role: roleSignal,
            isOwner: isOwnerSignal,
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('enforces OWNER vs ADMIN edit permissions, filters by search/role, and opens friend-code modal', async () => {
    const fixture = TestBed.createComponent(UserManagementComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    expect(cmp.canEdit(UserRole.ADMIN)).toBe(true);

    roleSignal.set(UserRole.ADMIN);
    expect(cmp.canEdit(UserRole.OWNER)).toBe(false);
    expect(cmp.canEdit(UserRole.ADMIN)).toBe(false);
    expect(cmp.canEdit(UserRole.USER)).toBe(true);

    const host = fixture.nativeElement as HTMLElement;
    const searchInput = host.querySelector<HTMLInputElement>('#user-search-input')!;
    searchInput.value = 'member';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(cmp.store.users().length).toBe(1);
    expect(cmp.store.users()[0].uid).toBe('uid-user');

    cmp.openFriendCodeModal();
    expect(modalServiceMock.open).toHaveBeenCalledWith(FriendCodeManagementModalComponent);
  });

  it('displays actual active/deactivated status badges and enforces hierarchy permission gating on action buttons', async () => {
    const fixture = TestBed.createComponent(UserManagementComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const rows = Array.from(host.querySelectorAll<HTMLTableRowElement>('tbody tr'));
    expect(rows).toHaveLength(4);

    // Active vs deactivated badges
    expect(rows[0].querySelector('.status-badge.active')?.textContent?.trim()).toBe('啟用中');
    expect(rows[0].classList.contains('is-deactivated')).toBe(false);
    // Self (uid-owner): no status toggle, no delete button
    expect(rows[0].querySelector('.status-toggle')).toBeNull();
    expect(rows[0].querySelector('.delete')).toBeNull();

    // Non-self ADMIN row when caller is OWNER: both toggle and delete allowed
    expect(rows[1].querySelector('.status-toggle.deactivate')).not.toBeNull();
    expect(rows[1].querySelector('.delete')).not.toBeNull();

    // Deactivated USER row: shows 已停用 badge + is-deactivated row + reactivate button
    const deactivatedRow = rows.find((r) => r.textContent?.includes('disabled@example.com'))!;
    expect(deactivatedRow.classList.contains('is-deactivated')).toBe(true);
    expect(deactivatedRow.querySelector('.status-badge.deactivated')?.textContent?.trim()).toBe(
      '已停用',
    );
    expect(deactivatedRow.querySelector('.status-toggle.reactivate')).not.toBeNull();

    // Switch caller to ADMIN (uid-admin): cannot toggle OWNER, self, or other ADMIN; can toggle USER; no delete buttons
    currentUserSignal.set({
      uid: 'uid-admin',
      email: 'admin@example.com',
      displayName: 'Admin',
      photoURL: '',
      isAnonymous: false,
    });
    roleSignal.set(UserRole.ADMIN);
    isOwnerSignal.set(false);
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    expect(cmp.canToggleStatus({ uid: 'uid-owner', role: UserRole.OWNER })).toBe(false);
    expect(cmp.canToggleStatus({ uid: 'uid-admin', role: UserRole.ADMIN })).toBe(false);
    expect(cmp.canToggleStatus({ uid: 'uid-other-admin', role: UserRole.ADMIN })).toBe(false);
    expect(cmp.canToggleStatus({ uid: 'uid-user', role: UserRole.USER })).toBe(true);

    const adminRows = Array.from(host.querySelectorAll<HTMLTableRowElement>('tbody tr'));
    const ownerRow = adminRows.find((r) => r.textContent?.includes('owner@example.com'))!;
    const selfAdminRow = adminRows.find((r) => r.textContent?.includes('admin@example.com'))!;
    const memberRow = adminRows.find((r) => r.textContent?.includes('member@example.com'))!;

    expect(ownerRow.querySelector('.status-toggle')).toBeNull();
    expect(selfAdminRow.querySelector('.status-toggle')).toBeNull();
    expect(memberRow.querySelector('.status-toggle.deactivate')).not.toBeNull();
    expect(host.querySelectorAll('.delete')).toHaveLength(0);
  });

  it('requires named ConfirmDialogService approval before deactivating/reactivating, updating role, or deleting user', async () => {
    const fixture = TestBed.createComponent(UserManagementComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    const activeMember = cmp.store.users().find((u) => u.uid === 'uid-user')!;
    const deactivatedMember = cmp.store.users().find((u) => u.uid === 'uid-deactivated')!;

    // Cancel deactivation -> no API call
    confirmDialogMock.openConfirm.mockResolvedValueOnce(false);
    await cmp.onToggleUserStatus(activeMember);
    expect(userServiceMock.updateUserStatus).not.toHaveBeenCalled();

    // Confirm deactivation -> calls PATCH /status { is_active: false } and updates row
    confirmDialogMock.openConfirm.mockResolvedValueOnce(true);
    await cmp.onToggleUserStatus(activeMember);
    fixture.detectChanges();

    expect(confirmDialogMock.openConfirm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tone: 'danger',
        message: expect.stringContaining('member@example.com'),
      }),
    );
    expect(userServiceMock.updateUserStatus).toHaveBeenCalledWith('uid-user', false);
    expect(cmp.store.users().find((u) => u.uid === 'uid-user')?.is_active).toBe(false);
    expect(toastServiceMock.success).toHaveBeenCalledWith('已停用使用者帳號');

    // Cancel reactivation -> no API call
    confirmDialogMock.openConfirm.mockResolvedValueOnce(false);
    await cmp.onToggleUserStatus(deactivatedMember);
    expect(userServiceMock.updateUserStatus).toHaveBeenCalledTimes(1);

    // Confirm reactivation -> calls PATCH /status { is_active: true } and updates row
    confirmDialogMock.openConfirm.mockResolvedValueOnce(true);
    await cmp.onToggleUserStatus(deactivatedMember);
    fixture.detectChanges();

    expect(confirmDialogMock.openConfirm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tone: 'primary',
        message: expect.stringContaining('disabled@example.com'),
      }),
    );
    expect(userServiceMock.updateUserStatus).toHaveBeenLastCalledWith('uid-deactivated', true);
    expect(cmp.store.users().find((u) => u.uid === 'uid-deactivated')?.is_active).toBe(true);
    expect(toastServiceMock.success).toHaveBeenLastCalledWith('已重新啟用使用者帳號');

    // Role update & delete flows
    const selectElem = document.createElement('select');
    const option = document.createElement('option');
    option.value = UserRole.FRIEND;
    option.selected = true;
    selectElem.appendChild(option);

    confirmDialogMock.openConfirm.mockResolvedValueOnce(false);
    await cmp.saveRole('uid-user', 'member@example.com', selectElem);
    expect(userServiceMock.updateUserRole).not.toHaveBeenCalled();

    confirmDialogMock.openConfirm.mockResolvedValueOnce(true);
    await cmp.saveRole('uid-user', 'member@example.com', selectElem);
    expect(userServiceMock.updateUserRole).toHaveBeenCalledWith('uid-user', UserRole.FRIEND);

    confirmDialogMock.openConfirm.mockResolvedValueOnce(true);
    await cmp.onDeleteUser('uid-user', 'member@example.com');
    expect(confirmDialogMock.openConfirm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tone: 'danger',
        message: expect.stringContaining('member@example.com'),
      }),
    );
    expect(userServiceMock.deleteUser).toHaveBeenCalledWith('uid-user');
  });

  it('surfaces mutation failures via ToastService without corrupting store state', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    userServiceMock.updateUserStatus.mockReturnValueOnce(
      throwError(() => ({ error: { detail: 'Only OWNER can modify ADMIN or OWNER users' } })),
    );
    userServiceMock.updateUserRole.mockReturnValueOnce(
      throwError(() => ({ error: { detail: 'Role update forbidden' } })),
    );
    userServiceMock.deleteUser.mockReturnValueOnce(
      throwError(() => ({ error: { detail: 'Cannot delete yourself' } })),
    );

    const fixture = TestBed.createComponent(UserManagementComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const cmp = fixture.componentInstance;
    const activeMember = cmp.store.users().find((u) => u.uid === 'uid-user')!;

    await cmp.onToggleUserStatus(activeMember);
    expect(toastServiceMock.error).toHaveBeenCalledWith(
      'Only OWNER can modify ADMIN or OWNER users',
    );
    expect(cmp.store.updatingStatusUid()).toBeNull();
    expect(cmp.store.users().find((u) => u.uid === 'uid-user')?.is_active).toBe(true);

    const selectElem = document.createElement('select');
    const option = document.createElement('option');
    option.value = UserRole.PAID;
    option.selected = true;
    selectElem.appendChild(option);

    await cmp.saveRole('uid-user', 'member@example.com', selectElem);
    expect(toastServiceMock.error).toHaveBeenCalledWith('Role update forbidden');

    await cmp.onDeleteUser('uid-user', 'member@example.com');
    expect(toastServiceMock.error).toHaveBeenCalledWith('Cannot delete yourself');
    expect(cmp.store.users().some((u) => u.uid === 'uid-user')).toBe(true);
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('renders unified header toolbar, filter-tabs wrapper, and single-DOM responsive card metadata without duplicate controls', async () => {
    const fixture = TestBed.createComponent(UserManagementComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;

    // Unified header toolbar contains both search box and friend-code CTA
    const headerRight = host.querySelector('.page-header .header-right')!;
    expect(headerRight).not.toBeNull();
    expect(headerRight.querySelector('#user-search-input')).not.toBeNull();
    expect(headerRight.querySelector('.friend-code-btn')).not.toBeNull();

    // Filter tabs wrapped in fade-hint container
    expect(host.querySelector('.filter-tabs-wrap > .filter-tabs')).not.toBeNull();

    // Self row groups email + 目前帳號 inside .identity-row and has no action footer
    const rows = Array.from(host.querySelectorAll<HTMLTableRowElement>('tbody tr.user-row'));
    expect(rows).toHaveLength(4);

    const selfRow = rows.find((r) => r.textContent?.includes('owner@example.com'))!;
    expect(selfRow.querySelector('.identity-row .email')?.textContent?.trim()).toBe(
      'owner@example.com',
    );
    expect(selfRow.querySelector('.identity-row .me-badge')?.textContent?.trim()).toBe('目前帳號');
    expect(selfRow.querySelector('.action-col')?.classList.contains('has-actions')).toBe(false);
    expect(cmp.hasRowActions({ uid: 'uid-owner', role: UserRole.OWNER })).toBe(false);

    // Non-self row exposes single-DOM mobile card labels and exactly one set of action controls
    const memberRow = rows.find((r) => r.textContent?.includes('member@example.com'))!;
    expect(memberRow.querySelector('.cell-role')?.getAttribute('data-label')).toBe('角色');
    expect(memberRow.querySelector('.cell-status')?.getAttribute('data-label')).toBe('狀態');
    expect(memberRow.querySelector('.cell-created')?.getAttribute('data-label')).toBe('註冊時間');
    expect(memberRow.querySelector('.cell-login')?.getAttribute('data-label')).toBe('最後登入');
    expect(memberRow.querySelector('.action-col')?.classList.contains('has-actions')).toBe(true);
    expect(memberRow.querySelectorAll('.status-toggle')).toHaveLength(1);
    expect(memberRow.querySelectorAll('.delete')).toHaveLength(1);
    expect(cmp.hasRowActions({ uid: 'uid-user', role: UserRole.USER })).toBe(true);

    // Role editing toggles .is-editing on the row for full-width mobile select layout
    cmp.startEdit('uid-user');
    fixture.detectChanges();
    expect(memberRow.classList.contains('is-editing')).toBe(true);
    expect(memberRow.querySelectorAll('select.role-select')).toHaveLength(1);

    cmp.cancelEdit();
    fixture.detectChanges();
    expect(memberRow.classList.contains('is-editing')).toBe(false);
  });
});
