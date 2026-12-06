import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ModalContainerComponent } from '../../components/modals/modal-container';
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

describe('ModalService & ModalContainerComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ModalContainerComponent],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('tracks stack state across open, close, and closeAll', () => {
    const service = TestBed.inject(ModalService);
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

  it('derives aria-labelledby from heading when ariaLabel is omitted, dismisses on Escape below cdk-overlay z-index, and restores focus', async () => {
    const service = TestBed.inject(ModalService);
    const fixture = TestBed.createComponent(ModalContainerComponent);

    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open Modal';
    document.body.appendChild(opener);
    opener.focus();

    service.open(DummyModalComponent, { label: 'test' });
    fixture.detectChanges();
    await fixture.whenStable();

    const hostEl = fixture.nativeElement as HTMLElement;
    const overlay = hostEl.querySelector<HTMLElement>('.modal-overlay');
    const dialog = hostEl.querySelector<HTMLElement>('[role="dialog"]');
    const heading = hostEl.querySelector<HTMLElement>('h3');

    expect(overlay?.style.zIndex).toBe('900');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(heading?.id).toBeTruthy();
    expect(dialog?.getAttribute('aria-labelledby')).toBe(heading?.id);
    expect(dialog?.getAttribute('aria-label')).toBeNull();

    // Escape during IME composition must not close the dialog.
    const imeEscape = new KeyboardEvent('keydown', { key: 'Escape', isComposing: true });
    document.dispatchEvent(imeEscape);
    fixture.detectChanges();
    expect(service.isOpen()).toBe(true);

    const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(escapeEvent);
    await Promise.resolve();
    fixture.detectChanges();
    expect(service.isOpen()).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(document.activeElement).toBe(opener);

    opener.remove();
  });

  it('consults close guards on requestClose and keeps modal open when guard returns false', async () => {
    const service = TestBed.inject(ModalService);
    let allowClose = false;
    const guard = vi.fn(async () => allowClose);

    service.open(DummyModalComponent);
    const unregister = service.registerCloseGuard(guard);

    expect(await service.requestClose()).toBe(false);
    expect(guard).toHaveBeenCalledTimes(1);
    expect(service.isOpen()).toBe(true);

    allowClose = true;
    expect(await service.requestClose()).toBe(true);
    expect(guard).toHaveBeenCalledTimes(2);
    expect(service.isOpen()).toBe(false);

    unregister();
  });
});
