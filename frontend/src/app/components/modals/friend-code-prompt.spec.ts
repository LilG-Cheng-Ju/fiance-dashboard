import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { ModalService } from '../../core/services/modal.service';
import { AuthStore } from '../../core/store/auth.store';
import { FriendCodePromptComponent } from './friend-code-prompt';

describe('FriendCodePromptComponent returnUrl preservation', () => {
  let modalServiceMock: { close: ReturnType<typeof vi.fn> };
  let authStoreMock: {
    redeemFriendCode: ReturnType<typeof vi.fn>;
    markPromptSeen: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    modalServiceMock = { close: vi.fn() };
    authStoreMock = {
      redeemFriendCode: vi.fn().mockResolvedValue({ ok: true }),
      markPromptSeen: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      imports: [FriendCodePromptComponent],
      providers: [
        provideRouter([]),
        { provide: ModalService, useValue: modalServiceMock },
        { provide: AuthStore, useValue: authStoreMock },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('navigates back to a safe /oauth/consent returnUrl after friend-code redemption', async () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(FriendCodePromptComponent);
    fixture.componentRef.setInput('data', {
      returnUrl: '/oauth/consent?request_id=req-77',
    });
    fixture.detectChanges();

    fixture.componentInstance.codeControl.setValue('G-FRIEND-12345678');
    await fixture.componentInstance.redeem();
    vi.advanceTimersByTime(2000);

    expect(modalServiceMock.close).toHaveBeenCalledTimes(1);
    expect(navSpy).toHaveBeenCalledWith('/oauth/consent?request_id=req-77');
  });

  it('ignores unsafe external returnUrl on skip while preserving safe returnUrl', async () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(FriendCodePromptComponent);
    fixture.componentRef.setInput('data', { returnUrl: '//evil.example/phish' });
    fixture.detectChanges();

    await fixture.componentInstance.skip();
    expect(modalServiceMock.close).toHaveBeenCalledTimes(1);
    expect(navSpy).not.toHaveBeenCalled();
  });
});
