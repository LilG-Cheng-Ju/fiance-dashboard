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

  it('renders dialog ARIA attributes, dismisses on Escape, and restores focus to opener', async () => {
    const service = TestBed.inject(ModalService);
    const fixture = TestBed.createComponent(ModalContainerComponent);

    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open Modal';
    document.body.appendChild(opener);
    opener.focus();

    service.open(DummyModalComponent, { label: 'test' }, { ariaLabel: '測試對話框' });
    fixture.detectChanges();
    await fixture.whenStable();

    const dialog = (fixture.nativeElement as HTMLElement).querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(dialog?.getAttribute('aria-label')).toBe('測試對話框');

    // Escape during IME composition must not close the dialog.
    const imeEscape = new KeyboardEvent('keydown', { key: 'Escape', isComposing: true });
    document.dispatchEvent(imeEscape);
    fixture.detectChanges();
    expect(service.isOpen()).toBe(true);

    const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(escapeEvent);
    fixture.detectChanges();
    expect(service.isOpen()).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(document.activeElement).toBe(opener);

    opener.remove();
  });
});
