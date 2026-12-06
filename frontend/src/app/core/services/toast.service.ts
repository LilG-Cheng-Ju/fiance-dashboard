import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import {
  ComponentRef,
  DestroyRef,
  InjectionToken,
  Injectable,
  Injector,
  Signal,
  inject,
  signal,
} from '@angular/core';
import { ToastContainerComponent } from '../../components/widgets/toast-container';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastOptions {
  message: string;
  tone?: ToastTone;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastBridge {
  readonly toasts: Signal<ToastItem[]>;
  triggerAction(id: string): void;
  dismiss(id: string): void;
}

export const TOAST_BRIDGE = new InjectionToken<ToastBridge>('TOAST_BRIDGE');

const DEFAULT_INFO_DURATION_MS = 4000;
const DEFAULT_ACTION_DURATION_MS = 6000;

/** Global toast notification service mounted via @angular/cdk/overlay. */
@Injectable({
  providedIn: 'root',
})
export class ToastService {
  private readonly overlay = inject(Overlay);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  private readonly itemsSignal = signal<ToastItem[]>([]);
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private overlayRef: OverlayRef | null = null;
  private containerRef: ComponentRef<ToastContainerComponent> | null = null;
  private nextId = 0;

  readonly toasts = this.itemsSignal.asReadonly();

  constructor() {
    // Keep live regions permanently mounted so screen readers reliably announce updates.
    this.ensureOverlayMounted();
    this.destroyRef.onDestroy(() => {
      this.clearAllTimers();
      this.disposeOverlay();
    });
  }

  show(options: ToastOptions): string {
    const tone: ToastTone = options.tone ?? 'info';
    const id = `toast-${++this.nextId}`;

    const item: ToastItem = {
      id,
      message: options.message,
      tone,
      actionLabel: options.actionLabel,
      onAction: options.onAction,
    };

    this.ensureOverlayMounted();
    this.itemsSignal.update((list) => [...list, item]);
    this.containerRef?.changeDetectorRef.markForCheck();

    const defaultDuration =
      tone === 'error'
        ? 0
        : options.actionLabel
          ? DEFAULT_ACTION_DURATION_MS
          : DEFAULT_INFO_DURATION_MS;
    const duration = options.durationMs ?? defaultDuration;

    if (duration > 0) {
      const timer = setTimeout(() => {
        this.dismiss(id);
      }, duration);
      this.timers.set(id, timer);
    }

    return id;
  }

  info(
    message: string,
    options?: Omit<ToastOptions, 'message' | 'tone'>,
  ): string {
    return this.show({ ...options, message, tone: 'info' });
  }

  success(
    message: string,
    options?: Omit<ToastOptions, 'message' | 'tone'>,
  ): string {
    return this.show({ ...options, message, tone: 'success' });
  }

  error(
    message: string,
    options?: Omit<ToastOptions, 'message' | 'tone'>,
  ): string {
    return this.show({ ...options, message, tone: 'error', durationMs: options?.durationMs ?? 0 });
  }

  triggerAction(id: string): void {
    const item = this.itemsSignal().find((t) => t.id === id);
    if (!item) {
      return;
    }
    this.dismiss(id);
    item.onAction?.();
  }

  dismiss(id: string): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(id);
    }

    this.itemsSignal.update((list) => list.filter((item) => item.id !== id));
    this.containerRef?.changeDetectorRef.markForCheck();
  }

  clear(): void {
    this.clearAllTimers();
    this.itemsSignal.set([]);
    this.containerRef?.changeDetectorRef.markForCheck();
  }

  private ensureOverlayMounted(): void {
    if (typeof document === 'undefined' || this.overlayRef?.hasAttached()) {
      return;
    }

    if (!this.overlayRef) {
      this.overlayRef = this.overlay.create({
        positionStrategy: this.overlay.position().global().bottom('24px').centerHorizontally(),
        scrollStrategy: this.overlay.scrollStrategies.noop(),
        hasBackdrop: false,
        panelClass: 'toast-overlay-pane',
      });
    }

    // Use a bridge token instead of injecting ToastService inside ToastContainerComponent
    // so synchronous mounting in the constructor never triggers NG0200 circular DI.
    const bridgeInjector = Injector.create({
      providers: [
        {
          provide: TOAST_BRIDGE,
          useValue: {
            toasts: this.toasts,
            triggerAction: (id: string) => this.triggerAction(id),
            dismiss: (id: string) => this.dismiss(id),
          } satisfies ToastBridge,
        },
      ],
      parent: this.injector,
    });

    const portal = new ComponentPortal(ToastContainerComponent, null, bridgeInjector);
    this.containerRef = this.overlayRef.attach(portal);
  }

  private clearAllTimers(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  private disposeOverlay(): void {
    this.containerRef = null;
    if (this.overlayRef) {
      this.overlayRef.dispose();
      this.overlayRef = null;
    }
  }
}
