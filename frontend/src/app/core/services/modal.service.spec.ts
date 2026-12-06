import { OverlayContainer } from '@angular/cdk/overlay';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ModalService } from './modal.service';

@Component({
  selector: 'app-test-modal-dummy',
  standalone: true,
  template: `
    <div class="dummy-dialog">
      <h3>測試標題</h3>
      <button type="button" class="inner-btn">Inner Action</button>
    </div>
  `,
})
class DummyModalComponent {
  readonly data = input<{ label?: string } | null>(null);
}

describe('ModalService (@angular/cdk/dialog)', () => {
  let service: ModalService;
  let overlayContainer: OverlayContainer;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ModalService);
    overlayContainer = TestBed.inject(OverlayContainer);
  });

  afterEach(() => {
    service.closeAll();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('tracks stack state across open, close, and closeAll using CDK DialogRef', () => {
    expect(service.isOpen()).toBe(false);
    expect(service.stack()).toEqual([]);

    service.open(DummyModalComponent, { label: 'first' }, { ariaLabel: '第一層視窗' });
    expect(service.isOpen()).toBe(true);
    expect(service.stack().length).toBe(1);
    expect(service.stack()[0].ariaLabel).toBe('第一層視窗');

    service.open(DummyModalComponent, { label: 'second' });
    expect(service.stack().length).toBe(2);

    service.close();
    expect(service.stack().length).toBe(1);
    expect(service.isOpen()).toBe(true);

    service.closeAll();
    expect(service.isOpen()).toBe(false);
    expect(service.stack()).toEqual([]);
  });

  it('renders inside cdk-dialog-container, derives aria-labelledby from heading, handles IME Escape, and restores focus', async () => {
    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open Modal';
    document.body.appendChild(opener);
    opener.focus();

    service.open(DummyModalComponent, { label: 'test' });
    await Promise.resolve();
    TestBed.tick();

    const containerEl = overlayContainer.getContainerElement();
    const dialog = containerEl.querySelector<HTMLElement>('[role="dialog"]');
    const heading = containerEl.querySelector<HTMLElement>('h3');

    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(heading?.id).toBeTruthy();
    expect(dialog?.getAttribute('aria-labelledby')).toBe(heading?.id);
    expect(dialog?.getAttribute('aria-label')).toBeNull();

    // Escape during IME composition must not close the dialog.
    const imeEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    dialog?.dispatchEvent(imeEscape);
    await Promise.resolve();
    expect(service.isOpen()).toBe(true);

    const escapeEvent = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    dialog?.dispatchEvent(escapeEvent);
    await Promise.resolve();
    TestBed.tick();
    expect(service.isOpen()).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(document.activeElement).toBe(opener);

    opener.remove();
  });

  it('consults close guards on backdrop click and requestClose before closing CDK Dialog', async () => {
    let allowClose = false;
    const guard = vi.fn(async () => allowClose);

    service.open(DummyModalComponent);
    const unregister = service.registerCloseGuard(guard);
    await Promise.resolve();
    TestBed.tick();

    const backdrop = overlayContainer
      .getContainerElement()
      .querySelector<HTMLElement>('.growpilot-dialog-backdrop');
    backdrop?.click();
    await Promise.resolve();
    expect(guard).toHaveBeenCalledTimes(1);
    expect(service.isOpen()).toBe(true);

    allowClose = true;
    expect(await service.requestClose()).toBe(true);
    expect(guard).toHaveBeenCalledTimes(2);
    expect(service.isOpen()).toBe(false);

    unregister();
  });
});
