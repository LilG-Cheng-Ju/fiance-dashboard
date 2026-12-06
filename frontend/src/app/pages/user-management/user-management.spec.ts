import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { FriendCodeManagementModalComponent } from '../../components/modals/friend-code-management';
import { User, UserProfile, UserRole } from '../../core/models/user.model';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { UserService } from '../../core/services/user.service';
import { AuthStore } from '../../core/store/auth.store';
import { UserManagementComponent } from './user-management';

function makeUser(overrides: Partial<User> = {}): User {
  return {
    uid: 'uid-user',
    email: 'member@example.com',
    role: UserRole.USER,
    created_at: '2026-01-01T00:00:00Z',
    last_login_at: '2026-12-06T00:00:00Z',
    has_seen_friend_code_prompt: true,
    ...overrides,
  };
}

describe('UserManagementComponent', () => {
  let roleSignal: ReturnType<typeof signal<UserRole>>;
  let isOwnerSignal: ReturnType<typeof signal<boolean>>;
  let userServiceMock: {
    getUsers: ReturnType<typeof vi.fn>;
    updateUserRole: ReturnType<typeof vi.fn>;
    deleteUser: ReturnType<typeof vi.fn>;
  };
  let confirmDialogMock: { openConfirm: ReturnType<typeof vi.fn> };
  let modalServiceMock: { open: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    roleSignal = signal(UserRole.OWNER);
    isOwnerSignal = signal(true);
    userServiceMock = {
      getUsers: vi.fn(() =>
        of([
          makeUser({ uid: 'uid-owner', email: 'owner@example.com', role: UserRole.OWNER }),
          makeUser({ uid: 'uid-admin', email: 'admin@example.com', role: UserRole.ADMIN }),
          makeUser({ uid: 'uid-user', email: 'member@example.com', role: UserRole.USER }),
        ]),
      ),
      updateUserRole: vi.fn((uid: string, role: UserRole) =>
        of(makeUser({ uid, email: 'member@example.com', role })),
      ),
      deleteUser: vi.fn(() => of(void 0)),
    };
    confirmDialogMock = { openConfirm: vi.fn().mockResolvedValue(true) };
    modalServiceMock = { open: vi.fn() };

    TestBed.configureTestingModule({
      imports: [UserManagementComponent],
      providers: [
        { provide: UserService, useValue: userServiceMock },
        { provide: ConfirmDialogService, useValue: confirmDialogMock },
        { provide: ModalService, useValue: modalServiceMock },
        { provide: Router, useValue: { navigate: vi.fn() } },
        {
          provide: AuthStore,
          useValue: {
            user: signal<UserProfile | null>({
              uid: 'uid-owner',
              email: 'owner@example.com',
              displayName: 'Owner',
              photoURL: '',
              isAnonymous: false,
            }),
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

  it('requires named ConfirmDialogService approval before updating role or deleting user', async () => {
    const fixture = TestBed.createComponent(UserManagementComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const cmp = fixture.componentInstance;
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
});
