import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { AssetView } from '../../core/models/asset.model';
import { SettingsStore } from '../../core/store/settings.store';
import { AssetFilterComponent, AssetFilterState } from '../widgets/asset-filter';
import { AssetCard } from './asset-card';

@Component({
  selector: 'app-asset-collection',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, AssetCard, AssetFilterComponent],
  templateUrl: './asset-collection.html',
  styleUrls: ['./asset-collection.scss'],
})
export class AssetCollectionComponent {
  private readonly settingsStore = inject(SettingsStore);

  assets = input.required<AssetView[]>();
  loading = input<boolean>(false);
  privacyMode = input<boolean | undefined>(undefined);

  addAsset = output<void>();
  selectAsset = output<AssetView>();

  filterComponent = viewChild.required(AssetFilterComponent);
  filterBtnRef = viewChild<ElementRef<HTMLButtonElement>>('filterBtn');
  currentFilter = signal<AssetFilterState>({ type: 'ALL', currency: 'ALL' });

  readonly skeletonSlots = [1, 2, 3, 4];

  readonly effectivePrivacyMode = computed(
    () => this.privacyMode() ?? this.settingsStore.privacyMode(),
  );

  readonly displayedAssets = computed(() => {
    const list = this.assets();
    const filter = this.currentFilter();

    return list.filter((asset) => {
      if (filter.type !== 'ALL' && asset.asset_type !== filter.type) {
        return false;
      }
      if (filter.currency !== 'ALL' && asset.currency !== filter.currency) {
        return false;
      }
      return true;
    });
  });

  onFilterChange(newState: AssetFilterState): void {
    this.currentFilter.set(newState);
  }

  onFilterClosed(): void {
    const btn = this.filterBtnRef()?.nativeElement;
    if (btn && btn.isConnected) {
      queueMicrotask(() => btn.focus());
    }
  }

  clearFilters(): void {
    this.filterComponent().reset();
    this.currentFilter.set({ type: 'ALL', currency: 'ALL' });
  }

  openAddAsset(): void {
    this.addAsset.emit();
  }
}
