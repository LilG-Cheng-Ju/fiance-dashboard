import { ChangeDetectionStrategy, Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Asset, AssetType } from '../../core/models/asset.model';
import { getAssetTypeLabel } from '../../core/utils/format.utils';

export interface AssetFilterState {
  type: AssetType | 'ALL';
  currency: string | 'ALL';
}

@Component({
  selector: 'app-asset-filter',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  templateUrl: './asset-filter.html',
  styleUrls: ['./asset-filter.scss'],
})
export class AssetFilterComponent {
  assets = input.required<Asset[]>();
  filterChange = output<AssetFilterState>();
  panelClosed = output<void>();

  private readonly panelRef = viewChild<ElementRef<HTMLElement>>('filterPanel');

  isPanelOpen = signal(false);
  activeFilter = signal<AssetFilterState>({ type: 'ALL', currency: 'ALL' });
  pendingFilter = signal<AssetFilterState>({ type: 'ALL', currency: 'ALL' });

  availableTypes = computed(() => [
    { label: '全部', value: 'ALL' },
    { label: getAssetTypeLabel(AssetType.CASH), value: AssetType.CASH },
    { label: getAssetTypeLabel(AssetType.STOCK), value: AssetType.STOCK },
    { label: getAssetTypeLabel(AssetType.CRYPTO), value: AssetType.CRYPTO },
    { label: getAssetTypeLabel(AssetType.GOLD), value: AssetType.GOLD },
    { label: getAssetTypeLabel(AssetType.PENDING), value: AssetType.PENDING },
    { label: getAssetTypeLabel(AssetType.LIABILITY), value: AssetType.LIABILITY },
    { label: getAssetTypeLabel(AssetType.CREDIT_CARD), value: AssetType.CREDIT_CARD },
  ]);

  availableCurrencies = computed(() => {
    const currencies = new Set(this.assets().map((a) => a.currency));
    return ['ALL', ...Array.from(currencies).sort()];
  });

  toggle(): void {
    const opening = !this.isPanelOpen();
    if (opening) {
      this.pendingFilter.set({ ...this.activeFilter() });
      this.isPanelOpen.set(true);
      queueMicrotask(() => {
        const firstBtn = this.panelRef()?.nativeElement.querySelector(
          'button.chip:not(:disabled)',
        ) as HTMLButtonElement | null;
        firstBtn?.focus();
      });
      return;
    }

    this.isPanelOpen.set(false);
  }

  setPendingType(type: string): void {
    this.pendingFilter.update((s) => ({ ...s, type: type as AssetType | 'ALL' }));
  }

  setPendingCurrency(currency: string): void {
    this.pendingFilter.update((s) => ({ ...s, currency }));
  }

  applyFilter(): void {
    const newFilter = this.pendingFilter();
    this.activeFilter.set(newFilter);
    this.filterChange.emit(newFilter);
    this.isPanelOpen.set(false);
    this.panelClosed.emit();
  }

  reset(): void {
    const initial: AssetFilterState = { type: 'ALL', currency: 'ALL' };
    this.pendingFilter.set(initial);
    this.activeFilter.set(initial);
    this.filterChange.emit(initial);
    this.isPanelOpen.set(false);
  }

  cancel(restoreFocus = false): void {
    this.isPanelOpen.set(false);
    if (restoreFocus) {
      this.panelClosed.emit();
    }
  }

  onEscape(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.cancel(true);
  }

  onGroupKeydown(event: KeyboardEvent): void {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) {
      return;
    }

    const group = event.currentTarget as HTMLElement | null;
    if (!group) return;

    const buttons = Array.from(group.querySelectorAll('button.chip:not(:disabled)')) as HTMLButtonElement[];
    if (buttons.length === 0) return;

    const currentIndex = buttons.indexOf(event.target as HTMLButtonElement);
    if (currentIndex === -1) return;

    event.preventDefault();

    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % buttons.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = buttons.length - 1;
    }

    buttons[nextIndex]?.focus();
  }

  isActive = computed(() => {
    const f = this.activeFilter();
    return f.type !== 'ALL' || f.currency !== 'ALL';
  });
}
