import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TOAST_BRIDGE } from '../../core/services/toast.service';

@Component({
  selector: 'app-toast-container',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './toast-container.html',
  styleUrls: ['./toast-container.scss'],
})
export class ToastContainerComponent {
  readonly bridge = inject(TOAST_BRIDGE);

  readonly politeToasts = computed(() =>
    this.bridge.toasts().filter((item) => item.tone !== 'error'),
  );
  readonly errorToasts = computed(() =>
    this.bridge.toasts().filter((item) => item.tone === 'error'),
  );

  getIcon(tone: string): string {
    switch (tone) {
      case 'success':
        return 'check_circle';
      case 'error':
        return 'error';
      default:
        return 'info';
    }
  }
}
