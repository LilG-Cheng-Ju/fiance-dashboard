import { Overlay, ScrollStrategy } from '@angular/cdk/overlay';
import { Injectable, Type, computed, inject, signal } from '@angular/core';

export interface ModalState<T = unknown> {
  id: string;
  component: Type<unknown>;
  data?: T;
  ariaLabel?: string;
}

export interface ModalOpenOptions {
  ariaLabel?: string;
}

@Injectable({
  providedIn: 'root',
})
export class ModalService {
  private readonly overlay = inject(Overlay);
  private readonly stackSignal = signal<ModalState[]>([]);
  private readonly openerMap = new Map<string, HTMLElement>();
  private scrollBlockStrategy: ScrollStrategy | null = null;

  readonly stack = this.stackSignal.asReadonly();
  readonly isOpen = computed(() => this.stackSignal().length > 0);

  open<T = unknown>(component: Type<unknown>, data?: T, options?: ModalOpenOptions): void {
    const opener =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const id = crypto.randomUUID();
    if (opener) {
      this.openerMap.set(id, opener);
    }

    const newModal: ModalState<T> = {
      id,
      component,
      data,
      ariaLabel: options?.ariaLabel,
    };

    const wasEmpty = this.stackSignal().length === 0;
    this.stackSignal.update((stack) => [...stack, newModal]);

    if (wasEmpty) {
      this.enableScrollLock();
    }
  }

  close(): void {
    const current = this.stackSignal();
    if (current.length === 0) {
      return;
    }

    const closingModal = current[current.length - 1];
    this.stackSignal.set(current.slice(0, -1));

    if (this.stackSignal().length === 0) {
      this.disableScrollLock();
    }

    const opener = this.openerMap.get(closingModal.id);
    this.openerMap.delete(closingModal.id);
    this.restoreFocus(opener);
  }

  closeAll(): void {
    const current = this.stackSignal();
    if (current.length === 0) {
      return;
    }

    const rootModal = current[0];
    const rootOpener = this.openerMap.get(rootModal.id);

    this.stackSignal.set([]);
    this.openerMap.clear();
    this.disableScrollLock();
    this.restoreFocus(rootOpener);
  }

  private enableScrollLock(): void {
    if (!this.scrollBlockStrategy) {
      this.scrollBlockStrategy = this.overlay.scrollStrategies.block();
    }
    this.scrollBlockStrategy.enable();
  }

  private disableScrollLock(): void {
    this.scrollBlockStrategy?.disable();
  }

  private restoreFocus(opener?: HTMLElement): void {
    if (!opener || !opener.isConnected) {
      return;
    }

    const focusFn = () => {
      if (opener.isConnected) {
        opener.focus();
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(focusFn);
    } else {
      queueMicrotask(focusFn);
    }
  }
}
