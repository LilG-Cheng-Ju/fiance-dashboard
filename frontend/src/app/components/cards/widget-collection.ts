import {
  Component,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { WIDGET_REGISTRY, WidgetId } from '../../core/config/widget.config';
import { AssetType, AssetView } from '../../core/models/asset.model';
import { SettingsStore } from '../../core/store/settings.store';
import { WidgetStore } from '../../core/store/widget.store';
import {
  getStockPaletteSteps,
  readChartTokens,
  resolveAssetCategoryColor,
} from '../../core/utils/chart-tokens.utils';
import { getAssetTypeLabel } from '../../core/utils/format.utils';
import { AllocationPieComponent, PieChartData } from '../widgets/allocation-pie';
import { WidgetCardComponent } from './widget-card';

@Component({
  selector: 'app-widget-collection',
  standalone: true,
  imports: [CommonModule, WidgetCardComponent, AllocationPieComponent],
  templateUrl: './widget-collection.html',
  styleUrls: ['./widget-collection.scss'],
})
export class WidgetCollectionComponent {
  assets = input.required<AssetView[]>();
  loading = input<boolean>(false);

  readonly widgetStore = inject(WidgetStore);
  readonly settingsStore = inject(SettingsStore);
  readonly registry = WIDGET_REGISTRY;

  toggleBtnRef = viewChild<ElementRef>('toggleBtn');
  settingsPanelRef = viewChild<ElementRef>('settingsPanel');

  private readonly chartTokens = computed(() => {
    this.settingsStore.theme();
    this.settingsStore.marketConvention();
    return readChartTokens();
  });

  constructor() {
    effect(() => {
      if (this.assets().length > 0) {
        const defaults = this.registry.filter((w) => w.defaultSelected).map((w) => w.id);
        this.widgetStore.initSelection(defaults);
      }
    });
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.widgetStore.isSettingsOpen()) return;

    const target = event.target as Node;
    const clickedInsidePanel = this.settingsPanelRef()?.nativeElement.contains(target);
    const clickedOnButton = this.toggleBtnRef()?.nativeElement.contains(target);

    if (!clickedInsidePanel && !clickedOnButton) {
      this.widgetStore.closeSettings();
    }
  }

  readonly assetPieData = computed<PieChartData[]>(() => {
    const assets = this.assets();
    const tokens = this.chartTokens();
    const excludedTypes = [AssetType.CREDIT_CARD, AssetType.LIABILITY, AssetType.PENDING];

    const grouped = assets
      .filter((a) => a.include_in_net_worth && !excludedTypes.includes(a.asset_type))
      .reduce(
        (acc, curr) => {
          // Use baseMarketValue so cross-currency asset slices compare apples to apples.
          const value = curr.baseMarketValue || 0;
          if (value > 0) {
            acc[curr.asset_type] = (acc[curr.asset_type] || 0) + value;
          }
          return acc;
        },
        {} as Record<string, number>,
      );

    return Object.keys(grouped).map((key) => ({
      name: getAssetTypeLabel(key),
      value: grouped[key],
      color: resolveAssetCategoryColor(key, tokens),
    }));
  });

  readonly twStockData = computed<PieChartData[]>(() => {
    const steps = getStockPaletteSteps(this.chartTokens());
    return this.assets()
      .filter((a) => a.asset_type === AssetType.STOCK && a.currency === 'TWD')
      .map((a, index) => ({
        name: a.name,
        value: a.nativeMarketValue || 0,
        color: steps[index % steps.length],
      }));
  });

  readonly usStockData = computed<PieChartData[]>(() => {
    const steps = getStockPaletteSteps(this.chartTokens());
    return this.assets()
      .filter((a) => a.asset_type === AssetType.STOCK && a.currency === 'USD')
      .map((a, index) => ({
        name: a.name,
        value: a.nativeMarketValue || 0,
        color: steps[index % steps.length],
      }));
  });

  readonly widgetStates = computed(() => {
    const currentAssets = this.assets();
    const selectedIds = this.widgetStore.selectedWidgets();

    return this.registry.map((def) => {
      const isAvailable = def.isAvailable(currentAssets);
      const isSelected = isAvailable && selectedIds.includes(def.id);
      return { def, isAvailable, isSelected };
    });
  });

  readonly visibleWidgets = computed(() => this.widgetStates().filter((s) => s.isSelected));

  toggleWidget(id: WidgetId, isAvailable: boolean): void {
    if (!isAvailable) return;
    this.widgetStore.toggleWidget(id, isAvailable);
  }
}
