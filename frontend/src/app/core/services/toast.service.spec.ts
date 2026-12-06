import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  let service: ToastService;
  let appRef: ApplicationRef;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({});
    service = TestBed.inject(ToastService);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    service.clear();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('mounts persistent live regions and supports info toast with Undo and auto-dismiss', () => {
    expect(document.querySelector('[role="status"]')).not.toBeNull();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();

    const undoSpy = vi.fn();
    const id = service.info('已封存項目', {
      actionLabel: '復原',
      onAction: undoSpy,
      durationMs: 3000,
    });
    appRef.tick();

    const statusEl = document.querySelector<HTMLElement>('[role="status"]');
    expect(statusEl).not.toBeNull();
    expect(statusEl?.textContent).toContain('已封存項目');

    const actionBtn = statusEl?.querySelector<HTMLButtonElement>('.toast-action-btn');
    expect(actionBtn?.textContent?.trim()).toBe('復原');
    actionBtn?.click();
    appRef.tick();

    expect(undoSpy).toHaveBeenCalledTimes(1);
    expect(service.toasts().find((t) => t.id === id)).toBeUndefined();

    service.info('自動關閉測試', { durationMs: 2000 });
    appRef.tick();
    expect(service.toasts().length).toBe(1);
    vi.advanceTimersByTime(2000);
    appRef.tick();
    expect(service.toasts().length).toBe(0);
  });

  it('mounts error toast with role="alert" that stays visible until dismissed', () => {
    service.error('結清失敗，請稍後再試');
    appRef.tick();

    vi.advanceTimersByTime(10000);
    appRef.tick();
    const alertEl = document.querySelector<HTMLElement>('[role="alert"]');
    expect(alertEl).not.toBeNull();
    expect(alertEl?.textContent).toContain('結清失敗，請稍後再試');

    const closeBtn = alertEl?.querySelector<HTMLButtonElement>('.toast-close-btn');
    expect(closeBtn).not.toBeNull();
    closeBtn?.click();
    appRef.tick();
    expect(service.toasts().length).toBe(0);
  });
});
