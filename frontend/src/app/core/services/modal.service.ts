import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { Overlay } from '@angular/cdk/overlay';
import { Injectable, Type, computed, inject, signal } from '@angular/core';
import { ModalContainerComponent } from '../../components/modals/modal-container';
import { isImeComposing } from '../utils/ime.utils';

export interface ModalDialogData<T = unknown> {
  id: string;
  component: Type<unknown>;
  data?: T;
  ariaLabel?: string;
}

export interface ModalState<T = unknown> {
  id: string;
  component: Type<unknown>;
  data?: T;
  ariaLabel?: string;
  dialogRef: DialogRef<unknown, ModalContainerComponent>;
}

export interface ModalOpenOptions {
  ariaLabel?: string;
}

export type ModalCloseGuard = () => boolean | Promise<boolean>;

/** Application modal stack service backed by @angular/cdk/dialog. */
@Injectable({
  providedIn: 'root',
})
export class ModalService {
  private readonly dialog = inject(Dialog);
  private readonly overlay = inject(Overlay);
  private readonly stackSignal = signal<ModalState[]>([]);
  private readonly closeGuardMap = new Map<string, ModalCloseGuard>();
  private readonly closingGuardInFlight = new Set<string>();

  readonly stack = this.stackSignal.asReadonly();
  readonly isOpen = computed(() => this.stackSignal().length > 0);

  open<T = unknown>(component: Type<unknown>, data?: T, options?: ModalOpenOptions): void {
    const id = crypto.randomUUID();
    const dialogData: ModalDialogData<T> = {
      id,
      component,
      data,
      ariaLabel: options?.ariaLabel,
    };

    const dialogRef = this.dialog.open<unknown, ModalDialogData<T>, ModalContainerComponent>(
      ModalContainerComponent,
      {
        data: dialogData,
        role: 'dialog',
        ariaModal: true,
        ariaLabel: options?.ariaLabel,
        hasBackdrop: true,
        backdropClass: 'growpilot-dialog-backdrop',
        panelClass: 'growpilot-dialog-panel',
        autoFocus: 'first-tabbable',
        restoreFocus: true,
        disableClose: true,
        scrollStrategy: this.overlay.scrollStrategies.block(),
      },
    );

    const newModal: ModalState<T> = {
      id,
      component,
      data,
      ariaLabel: options?.ariaLabel,
      dialogRef,
    };

    this.stackSignal.update((stack) => [...stack, newModal]);

    dialogRef.backdropClick.subscribe(() => {
      if (this.isTopmostOpenDialog(dialogRef)) {
        void this.requestCloseFor(id);
      }
    });

    dialogRef.keydownEvents.subscribe((event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !isImeComposing(event) &&
        this.isTopmostOpenDialog(dialogRef)
      ) {
        event.preventDefault();
        event.stopPropagation();
        void this.requestCloseFor(id);
      }
    });

    dialogRef.closed.subscribe(() => {
      this.removeFromStack(id);
    });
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
    return this.requestCloseFor(current[current.length - 1].id);
  }

  close(): void {
    const current = this.stackSignal();
    if (current.length === 0) {
      return;
    }

    const closingModal = current[current.length - 1];
    this.removeFromStack(closingModal.id);
    closingModal.dialogRef.close();
  }

  closeAll(): void {
    const current = [...this.stackSignal()];
    if (current.length === 0) {
      return;
    }

    this.stackSignal.set([]);
    this.closeGuardMap.clear();
    this.closingGuardInFlight.clear();

    for (let i = current.length - 1; i >= 0; i -= 1) {
      current[i].dialogRef.close();
    }
  }

  private async requestCloseFor(targetId: string): Promise<boolean> {
    const current = this.stackSignal();
    if (current.length === 0 || current[current.length - 1].id !== targetId) {
      return false;
    }
    if (this.closingGuardInFlight.has(targetId)) {
      return false;
    }

    const guard = this.closeGuardMap.get(targetId);
    if (!guard) {
      this.close();
      return true;
    }

    this.closingGuardInFlight.add(targetId);
    try {
      const allowed = await guard();
      if (!allowed) {
        return false;
      }

      const latest = this.stackSignal();
      if (latest.length > 0 && latest[latest.length - 1].id === targetId) {
        this.close();
      }
      return true;
    } finally {
      this.closingGuardInFlight.delete(targetId);
    }
  }

  private isTopmostOpenDialog(dialogRef: DialogRef<unknown, ModalContainerComponent>): boolean {
    const openDialogs = this.dialog.openDialogs;
    return openDialogs.length > 0 && openDialogs[openDialogs.length - 1] === dialogRef;
  }

  private removeFromStack(id: string): void {
    this.closeGuardMap.delete(id);
    this.closingGuardInFlight.delete(id);
    this.stackSignal.update((stack) => stack.filter((entry) => entry.id !== id));
  }
}
