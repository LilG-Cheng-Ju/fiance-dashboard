import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ModalService } from '../../core/services/modal.service';
import { ThemePreference, ThemeService } from '../../core/services/theme.service';
import { RateStore } from '../../core/store/exchange-rate.store';
import { MarketConvention, SettingsStore } from '../../core/store/settings.store';
import { PatManagementModalComponent } from './pat-management-modal';

interface ThemeOption {
  readonly value: ThemePreference;
  readonly label: string;
  readonly icon: string;
}

interface MarketOption {
  readonly value: MarketConvention;
  readonly label: string;
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  { value: 'light', label: '淺色', icon: 'light_mode' },
  { value: 'dark', label: '深色', icon: 'dark_mode' },
  { value: 'system', label: '跟隨系統', icon: 'contrast' },
];

const MARKET_OPTIONS: readonly MarketOption[] = [
  { value: 'tw', label: '台股（紅漲綠跌）' },
  { value: 'us', label: '美股（綠漲紅跌）' },
];

@Component({
  selector: 'app-settings-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [],
  templateUrl: './settings-modal.html',
  styleUrls: ['./settings-modal.scss'],
})
export class SettingsModalComponent {
  private readonly modalService = inject(ModalService);

  readonly settingsStore = inject(SettingsStore);
  readonly rateStore = inject(RateStore);
  readonly themeService = inject(ThemeService);
  readonly themeOptions = THEME_OPTIONS;
  readonly marketOptions = MARKET_OPTIONS;

  readonly marketIndex = computed(() =>
    this.settingsStore.marketConvention() === 'us' ? 1 : 0,
  );

  readonly themeIndex = computed(() => {
    const idx = this.themeOptions.findIndex((o) => o.value === this.themeService.preference());
    return idx >= 0 ? idx : 0;
  });

  onBaseCurrencyChange(event: Event): void {
    const baseCurrency = (event.target as HTMLSelectElement).value;
    this.settingsStore.updateSettings({ baseCurrency });
  }

  setMarketConvention(marketConvention: MarketConvention): void {
    this.settingsStore.setMarketConvention(marketConvention);
  }

  onShowOriginalChange(event: Event): void {
    const showOriginalCurrency = (event.target as HTMLInputElement).checked;
    this.settingsStore.updateSettings({ showOriginalCurrency });
  }

  onAutoFillRateChange(event: Event): void {
    const autoFillExchangeRate = (event.target as HTMLInputElement).checked;
    this.settingsStore.updateSettings({ autoFillExchangeRate });
  }

  setTheme(pref: ThemePreference): void {
    this.settingsStore.setTheme(pref);
  }

  openPatManagement(): void {
    this.modalService.open(PatManagementModalComponent, undefined, { ariaLabel: 'AI 連線' });
  }

  close(): void {
    this.modalService.close();
  }
}
