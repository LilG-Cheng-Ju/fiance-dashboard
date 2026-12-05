import { Injectable, Type, computed, signal } from '@angular/core';

export interface ModalState<T = unknown> {
  id: string;
  component: Type<unknown>;
  data?: T;
}

@Injectable({
  providedIn: 'root',
})
export class ModalService {
  private stackSignal = signal<ModalState[]>([]);

  readonly stack = this.stackSignal.asReadonly();

  readonly isOpen = computed(() => this.stackSignal().length > 0);

  open<T = unknown>(component: Type<unknown>, data?: T): void {
    const newModal: ModalState<T> = {
      id: crypto.randomUUID(),
      component,
      data,
    };

    this.stackSignal.update((stack) => [...stack, newModal]);
    document.body.style.overflow = 'hidden';
  }

  close(): void {
    this.stackSignal.update((stack) => {
      if (stack.length === 0) return stack;
      return stack.slice(0, -1);
    });

    if (this.stackSignal().length === 0) {
      document.body.style.overflow = '';
    }
  }

  closeAll(): void {
    this.stackSignal.set([]);
    document.body.style.overflow = '';
  }
}
