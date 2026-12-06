import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthStore } from '../../core/store/auth.store';
import { LoginComponent } from './login';

describe('LoginComponent', () => {
  let loadingSignal: ReturnType<typeof signal<boolean>>;
  let errorSignal: ReturnType<typeof signal<string | null>>;
  let authStoreMock: {
    loading: typeof loadingSignal;
    error: typeof errorSignal;
    loginWithEmail: ReturnType<typeof vi.fn>;
    register: ReturnType<typeof vi.fn>;
    loginWithGoogle: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    loadingSignal = signal(false);
    errorSignal = signal<string | null>(null);
    authStoreMock = {
      loading: loadingSignal,
      error: errorSignal,
      loginWithEmail: vi.fn().mockResolvedValue(undefined),
      register: vi.fn().mockResolvedValue(undefined),
      loginWithGoogle: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [{ provide: AuthStore, useValue: authStoreMock }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('switches between signin and signup modes and validates fields on submit', async () => {
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('h1')?.textContent?.trim()).toBe('歡迎回來');

    await fixture.componentInstance.onSubmit();
    fixture.detectChanges();
    expect(host.querySelector('#login-email-error')?.textContent).toContain('請輸入電子郵件');
    expect(authStoreMock.loginWithEmail).not.toHaveBeenCalled();

    const signupTab = Array.from(host.querySelectorAll<HTMLButtonElement>('.mode-tab')).find((btn) =>
      btn.textContent?.includes('註冊'),
    );
    signupTab?.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.isLoginMode()).toBe(false);
    expect(host.querySelector('#login-display-name')).toBeTruthy();

    fixture.componentInstance.authForm.setValue({
      displayName: 'Clement',
      email: 'clement@example.com',
      password: 'password123',
    });
    await fixture.componentInstance.onSubmit();

    expect(authStoreMock.register).toHaveBeenCalledWith(
      'clement@example.com',
      'password123',
      'Clement',
    );
  });

  it('triggers Google login and displays server error banner when AuthStore errors', () => {
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('.google-btn')?.click();
    expect(authStoreMock.loginWithGoogle).toHaveBeenCalledTimes(1);

    errorSignal.set('帳號或密碼錯誤');
    fixture.detectChanges();
    expect(host.querySelector('.error-banner')?.textContent).toContain('帳號或密碼錯誤');
  });
});
