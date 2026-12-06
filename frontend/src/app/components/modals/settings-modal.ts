import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ModalService } from '../../core/services/modal.service';
import { ThemePreference, ThemeService } from '../../core/services/theme.service';
import { RateStore } from '../../core/store/exchange-rate.store';
import { MarketConvention, SettingsStore } from '../../core/store/settings.store';
import { PatManagementModalComponent } from './pat-management-modal';

interface ThemeOption {
  value: ThemePreference;
  label: string;
  icon: string;
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  { value: 'light', label: '淺色', icon: 'light_mode' },
  { value: 'dark', label: '深色', icon: 'dark_mode' },
  { value: 'system', label: '跟隨系統', icon: 'contrast' },
];

@Component({
  selector: 'app-settings-modal',
  standalone: true,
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

  onBaseCurrencyChange(event: Event): void {
    const baseCurrency = (event.target as HTMLSelectElement).value;
    this.settingsStore.updateSettings({ baseCurrency });
  }

  onMarketConventionChange(event: Event): void {
    const marketConvention = (event.target as HTMLSelectElement).value as MarketConvention;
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
    this.modalService.open(PatManagementModalComponent, undefined, { ariaLabel: '個人存取權杖管理' });
  }

  close(): void {
    this.modalService.close();
  }
}
