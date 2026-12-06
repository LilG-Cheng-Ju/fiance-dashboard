import {
  CdkConnectedOverlay,
  CdkOverlayOrigin,
  ConnectedPosition,
} from '@angular/cdk/overlay';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  PLATFORM_ID,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  TOOLTIP_OVERLAY_POSITIONS,
  injectMenuCloseScrollStrategy,
  isClickInsideElement,
} from '../../core/utils/overlay-positions.utils';

export type TooltipPlacement =
  | 'top'
  | 'bottom'
  | 'top-right'
  | 'bottom-right'
  | 'top-left'
  | 'bottom-left';

let nextTooltipId = 0;

const BOTTOM_FIRST_POSITIONS: ConnectedPosition[] = [
  TOOLTIP_OVERLAY_POSITIONS[1],
  TOOLTIP_OVERLAY_POSITIONS[0],
  TOOLTIP_OVERLAY_POSITIONS[2],
  TOOLTIP_OVERLAY_POSITIONS[3],
];

@Component({
  selector: 'app-info-tooltip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CdkOverlayOrigin, CdkConnectedOverlay],
  templateUrl: './info-tooltip.html',
  styleUrls: ['./info-tooltip.scss'],
})
export class InfoTooltipComponent {
  readonly text = input.required<string>();
  readonly placement = input<TooltipPlacement>('top');
  readonly mobilePlacement = input<TooltipPlacement | undefined>(undefined);
  readonly ariaLabel = input<string>('說明資訊');

  readonly isOpen = signal(false);
  readonly isMobile = signal(false);
  readonly tooltipId = `info-tooltip-${++nextTooltipId}`;
  readonly scrollStrategy = injectMenuCloseScrollStrategy();

  private readonly triggerButton = viewChild<ElementRef<HTMLButtonElement>>('triggerBtn');
  private readonly platformId = inject(PLATFORM_ID);
  private isTouch = false;
  private justOpenedOnFocus = false;

  readonly activePlacement = computed(() => {
    const mobilePlace = this.mobilePlacement();
    if (this.isMobile() && mobilePlace) {
      return mobilePlace;
    }
    return this.placement();
  });

  readonly positions = computed<ConnectedPosition[]>(() => {
    const place = this.activePlacement();
    return place.startsWith('bottom') ? BOTTOM_FIRST_POSITIONS : TOOLTIP_OVERLAY_POSITIONS;
  });

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      this.isMobile.set(window.innerWidth <= 768);
    }
  }

  @HostListener('window:resize')
  onResize(): void {
    if (isPlatformBrowser(this.platformId)) {
      this.isMobile.set(window.innerWidth <= 768);
    }
  }

  @HostListener('document:keydown.escape', ['$event'])
  onDocumentEscape(event: Event): void {
    if (this.isOpen()) {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
  }

  onEscape(event: Event): void {
    if (this.isOpen()) {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
  }

  onTouchStart(): void {
    this.isTouch = true;
  }

  onMouseEnter(): void {
    if (!this.isTouch) {
      this.isOpen.set(true);
    }
  }

  onMouseLeave(): void {
    if (!this.isTouch) {
      this.isOpen.set(false);
    }
  }

  onFocus(): void {
    if (!this.isOpen()) {
      this.isOpen.set(true);
      this.justOpenedOnFocus = true;
      setTimeout(() => {
        this.justOpenedOnFocus = false;
      }, 150);
    }
  }

  onBlur(): void {
    this.justOpenedOnFocus = false;
    this.isOpen.set(false);
  }

  onClick(event: Event): void {
    event.stopPropagation();
    if (this.justOpenedOnFocus) {
      this.justOpenedOnFocus = false;
      this.isOpen.set(true);
      return;
    }
    this.isOpen.update((v) => !v);
  }

  onOutsideClick(event: MouseEvent): void {
    if (isClickInsideElement(event, this.triggerButton()?.nativeElement)) {
      return;
    }
    this.isOpen.set(false);
    this.isTouch = false;
  }

  close(): void {
    this.justOpenedOnFocus = false;
    this.isOpen.set(false);
  }
}
