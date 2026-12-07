import { CdkMenu, CdkMenuItemCheckbox } from '@angular/cdk/menu';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { WIDGET_REGISTRY, WidgetId } from '../../core/config/widget.config';
import { AssetType, AssetView } from '../../core/models/asset.model';
import { SettingsStore } from '../../core/store/settings.store';
import { WidgetStore } from '../../core/store/widget.store';
import {
  ChartTokens,
  getStockPaletteSteps,
  readChartTokens,
  resolveAssetCategoryColor,
} from '../../core/utils/chart-tokens.utils';
import { getAssetTypeLabel } from '../../core/utils/format.utils';
import { AllocationPieComponent, PieChartData } from '../widgets/allocation-pie';
import { WidgetCardComponent } from './widget-card';

const MAX_STOCK_PIE_SLICES = 5;

function buildTopHoldingSlices(
  assets: readonly AssetView[],
  currency: string,
  tokens: ChartTokens,
): PieChartData[] {
  const sorted = assets
    .filter(
      (a) =>
        a.asset_type === AssetType.STOCK &&
        a.currency === currency &&
        (a.nativeMarketValue || 0) > 0,
    )
    .sort((a, b) => (b.nativeMarketValue || 0) - (a.nativeMarketValue || 0));

  const steps = getStockPaletteSteps(tokens);
  if (sorted.length <= MAX_STOCK_PIE_SLICES) {
    return sorted.map((a, index) => ({
      name: a.name,
      value: a.nativeMarketValue || 0,
      color: steps[index],
    }));
  }

  const topCount = MAX_STOCK_PIE_SLICES - 1;
  const topSlices: PieChartData[] = sorted.slice(0, topCount).map((a, index) => ({
    name: a.name,
    value: a.nativeMarketValue || 0,
    color: steps[index],
  }));
  const otherValue = sorted
    .slice(topCount)
    .reduce((sum, a) => sum + (a.nativeMarketValue || 0), 0);

  if (otherValue > 0) {
    topSlices.push({
      name: '其他',
      value: otherValue,
      color: tokens.other,
    });
  }

  return topSlices;
}

@Component({
  selector: 'app-widget-collection',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, CdkMenu, CdkMenuItemCheckbox, WidgetCardComponent, AllocationPieComponent],
  templateUrl: './widget-collection.html',
  styleUrls: ['./widget-collection.scss'],
})
export class WidgetCollectionComponent {
  assets = input.required<AssetView[]>();
  loading = input<boolean>(false);

  readonly widgetStore = inject(WidgetStore);
  readonly settingsStore = inject(SettingsStore);
  readonly registry = WIDGET_REGISTRY;

  toggleBtnRef = viewChild<ElementRef<HTMLButtonElement>>('toggleBtn');
  settingsPanelRef = viewChild<ElementRef<HTMLElement>>('settingsPanel');
  settingsMenuRef = viewChild(CdkMenu);

  private readonly expandedTables = signal<Partial<Record<WidgetId, boolean>>>({});

  private readonly chartTokens = computed(() => {
    this.settingsStore.resolvedTheme();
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
          const value = curr.baseMarketValue;
          if (value !== null && value > 0) {
            acc[curr.asset_type] = (acc[curr.asset_type] || 0) + value;
          }
          return acc;
        },
        {} as Record<string, number>,
      );

    return Object.keys(grouped)
      .sort((a, b) => grouped[b] - grouped[a])
      .map((key) => ({
        name: getAssetTypeLabel(key),
        value: grouped[key],
        color: resolveAssetCategoryColor(key, tokens),
      }));
  });

  readonly twStockData = computed<PieChartData[]>(() =>
    buildTopHoldingSlices(this.assets(), 'TWD', this.chartTokens()),
  );

  readonly usStockData = computed<PieChartData[]>(() =>
    buildTopHoldingSlices(this.assets(), 'USD', this.chartTokens()),
  );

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

  onToggleSettingsPanel(): void {
    const wasOpen = this.widgetStore.isSettingsOpen();
    this.widgetStore.toggleSettings();
    if (!wasOpen) {
      queueMicrotask(() => {
        this.settingsMenuRef()?.focusFirstItem('keyboard');
      });
    }
  }

  onSettingsEscape(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.widgetStore.closeSettings();
    const btn = this.toggleBtnRef()?.nativeElement;
    if (btn && btn.isConnected) {
      queueMicrotask(() => btn.focus());
    }
  }

  toggleWidget(id: WidgetId, isAvailable: boolean): void {
    if (!isAvailable) return;
    this.widgetStore.toggleWidget(id, isAvailable);
  }

  isTableExpanded(id: WidgetId): boolean {
    return Boolean(this.expandedTables()[id]);
  }

  toggleTable(id: WidgetId): void {
    this.expandedTables.update((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  }

  hasWidgetData(id: WidgetId): boolean {
    switch (id) {
      case 'PIE_ASSET':
        return this.assetPieData().length > 0;
      case 'PIE_TW':
        return this.twStockData().length > 0;
      case 'PIE_US':
        return this.usStockData().length > 0;
      default:
        return false;
    }
  }
}
