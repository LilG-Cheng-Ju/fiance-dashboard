import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ModalService } from '../../core/services/modal.service';
import { RateStore } from '../../core/store/exchange-rate.store';
import { MarketConvention, SettingsStore } from '../../core/store/settings.store';
import { PatManagementModalComponent } from './pat-management-modal';

type SettingsFormControls = {
  baseCurrency: FormControl<string>;
  showOriginalCurrency: FormControl<boolean>;
  autoFillExchangeRate: FormControl<boolean>;
  marketConvention: FormControl<MarketConvention>;
  darkMode: FormControl<boolean>;
};

@Component({
  selector: 'app-settings-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  templateUrl: './settings-modal.html',
  styleUrls: ['./settings-modal.scss'],
})
export class SettingsModalComponent {
  private readonly fb = inject(FormBuilder);
  private readonly modalService = inject(ModalService);

  readonly settingsStore = inject(SettingsStore);
  readonly rateStore = inject(RateStore);

  readonly form: FormGroup<SettingsFormControls>;

  constructor() {
    this.form = this.fb.nonNullable.group({
      baseCurrency: [this.settingsStore.baseCurrency()],
      showOriginalCurrency: [this.settingsStore.showOriginalCurrency()],
      autoFillExchangeRate: [this.settingsStore.autoFillExchangeRate()],
      marketConvention: [this.settingsStore.marketConvention()],
      darkMode: [this.settingsStore.theme() === 'dark'],
    });

    this.form.controls.baseCurrency.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((baseCurrency) => {
        this.settingsStore.updateSettings({ baseCurrency });
      });

    this.form.controls.showOriginalCurrency.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((showOriginalCurrency) => {
        this.settingsStore.updateSettings({ showOriginalCurrency });
      });

    this.form.controls.autoFillExchangeRate.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((autoFillExchangeRate) => {
        this.settingsStore.updateSettings({ autoFillExchangeRate });
      });

    this.form.controls.marketConvention.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((convention) => {
        this.settingsStore.setMarketConvention(convention);
      });

    this.form.controls.darkMode.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((isDark) => {
        this.settingsStore.setTheme(isDark ? 'dark' : 'light');
      });
  }

  openPatManagement(): void {
    this.modalService.open(PatManagementModalComponent, undefined, { ariaLabel: '個人存取權杖管理' });
  }

  close(): void {
    this.modalService.close();
  }
}
