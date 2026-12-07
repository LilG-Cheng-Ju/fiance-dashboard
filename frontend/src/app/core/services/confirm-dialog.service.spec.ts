import { Dialog } from '@angular/cdk/dialog';
import { OverlayContainer } from '@angular/cdk/overlay';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConfirmDialogService } from './confirm-dialog.service';

describe('ConfirmDialogService', () => {
  let service: ConfirmDialogService;
  let appRef: ApplicationRef;
  let overlayContainer: OverlayContainer;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ConfirmDialogService);
    appRef = TestBed.inject(ApplicationRef);
    overlayContainer = TestBed.inject(OverlayContainer);
  });

  afterEach(() => {
    TestBed.inject(Dialog).closeAll();
    TestBed.resetTestingModule();
  });

  it('renders an alertdialog with named message and resolves true on accept', async () => {
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();

    const pending = service.openConfirm({
      title: '刪除資產',
      message: '確定要刪除「台積電」嗎？',
      confirmText: '確認刪除',
      cancelText: '取消',
      tone: 'danger',
    });

    appRef.tick();
    await Promise.resolve();
    appRef.tick();

    const containerEl = overlayContainer.getContainerElement();
    const backdropEl = containerEl.querySelector<HTMLElement>('.growpilot-dialog-backdrop');
    const panelEl = containerEl.querySelector<HTMLElement>('.growpilot-dialog-panel');
    expect(backdropEl).not.toBeNull();
    expect(panelEl).not.toBeNull();

    const dialogEl = document.querySelector<HTMLElement>('[role="alertdialog"]');
    expect(dialogEl).not.toBeNull();
    expect(dialogEl?.getAttribute('aria-modal')).toBe('true');
    expect(dialogEl?.getAttribute('aria-labelledby')).toBe('confirm-dialog-title');
    expect(dialogEl?.textContent).toContain('確定要刪除「台積電」嗎？');

    const buttons = Array.from(dialogEl?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    const acceptBtn = buttons.find((btn) => btn.textContent?.includes('確認刪除'));
    expect(acceptBtn).toBeDefined();
    acceptBtn?.click();
    appRef.tick();

    await expect(pending).resolves.toBe(true);
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('resolves false on cancel and on Escape dismissal', async () => {
    const cancelPending = service.openConfirm({
      title: '變更權限',
      message: '確定要變更嗎？',
    });

    appRef.tick();
    await Promise.resolve();
    appRef.tick();

    const cancelBtn = document.querySelector<HTMLButtonElement>('[role="alertdialog"] .btn-ghost');
    expect(cancelBtn).not.toBeNull();
    cancelBtn?.click();
    appRef.tick();
    await expect(cancelPending).resolves.toBe(false);

    const escPending = service.openConfirm({
      title: '變更權限',
      message: '確定要變更嗎？',
    });

    appRef.tick();
    await Promise.resolve();
    appRef.tick();

    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }),
    );
    appRef.tick();
    await expect(escPending).resolves.toBe(false);
  });
});
