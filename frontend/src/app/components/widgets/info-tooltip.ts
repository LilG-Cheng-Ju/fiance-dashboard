import {
  Component,
  ElementRef,
  HostListener,
  PLATFORM_ID,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

export type TooltipPlacement =
  | 'top'
  | 'bottom'
  | 'top-right'
  | 'bottom-right'
  | 'top-left'
  | 'bottom-left';

@Component({
  selector: 'app-info-tooltip',
  standalone: true,
  imports: [],
  templateUrl: './info-tooltip.html',
  styleUrls: ['./info-tooltip.scss'],
})
export class InfoTooltipComponent {
  text = input.required<string>();
  placement = input<TooltipPlacement>('top');
  mobilePlacement = input<TooltipPlacement | undefined>(undefined);

  isOpen = signal(false);
  isMobile = signal(false);

  private el = inject(ElementRef);
  private platformId = inject(PLATFORM_ID);
  private isTouch = false;

  activePlacement = computed(() => {
    const mobilePlace = this.mobilePlacement();
    if (this.isMobile() && mobilePlace) {
      return mobilePlace;
    }
    return this.placement();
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

  onClick(event: Event): void {
    event.stopPropagation();

    if (this.isTouch) {
      this.isOpen.update((v) => !v);
    } else {
      this.isOpen.set(true);
    }
  }

  @HostListener('document:touchstart', ['$event'])
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    if (!this.el.nativeElement.contains(event.target)) {
      this.isOpen.set(false);
      this.isTouch = false;
    }
  }
}