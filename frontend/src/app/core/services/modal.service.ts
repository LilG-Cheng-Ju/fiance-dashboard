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

export type ModalCloseGuard = () => boolean | Promise<boolean>;

@Injectable({
  providedIn: 'root',
})
export class ModalService {
  private readonly overlay = inject(Overlay);
  private readonly stackSignal = signal<ModalState[]>([]);
  private readonly openerMap = new Map<string, HTMLElement>();
  private readonly closeGuardMap = new Map<string, ModalCloseGuard>();
  private readonly closingGuardInFlight = new Set<string>();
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

  /**
   * Register a close guard on the current topmost modal (e.g., dirty-form confirmation).
   * Returns an unregister callback suitable for DestroyRef cleanup.
   */
  registerCloseGuard(guard: ModalCloseGuard): () => void {
    const current = this.stackSignal();
    if (current.length === 0) {
      return () => {};
    }
    const targetId = current[current.length - 1].id;
    this.closeGuardMap.set(targetId, guard);

    return () => {
      if (this.closeGuardMap.get(targetId) === guard) {
        this.closeGuardMap.delete(targetId);
      }
    };
  }

  /**
   * Attempt to close the topmost modal after consulting its close guard if registered.
   * Use `close()` directly for unconditional post-save dismissal.
   */
  async requestClose(): Promise<boolean> {
    const current = this.stackSignal();
    if (current.length === 0) {
      return false;
    }

    const topModal = current[current.length - 1];
    if (this.closingGuardInFlight.has(topModal.id)) {
      return false;
    }

    const guard = this.closeGuardMap.get(topModal.id);
    if (!guard) {
      this.close();
      return true;
    }

    this.closingGuardInFlight.add(topModal.id);
    try {
      const allowed = await guard();
      if (!allowed) {
        return false;
      }

      const latest = this.stackSignal();
      if (latest.length > 0 && latest[latest.length - 1].id === topModal.id) {
        this.close();
      }
      return true;
    } finally {
      this.closingGuardInFlight.delete(topModal.id);
    }
  }

  close(): void {
    const current = this.stackSignal();
    if (current.length === 0) {
      return;
    }

    const closingModal = current[current.length - 1];
    this.stackSignal.set(current.slice(0, -1));
    this.closeGuardMap.delete(closingModal.id);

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
    this.closeGuardMap.clear();
    this.closingGuardInFlight.clear();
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
