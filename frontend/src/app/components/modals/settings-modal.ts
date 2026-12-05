import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ModalService } from '../../core/services/modal.service';
import { RateStore } from '../../core/store/exchange-rate.store';
import { SettingsStore } from '../../core/store/settings.store';
import { PatManagementModalComponent } from './pat-management-modal';

type SettingsFormControls = {
  baseCurrency: FormControl<string>;
  showOriginalCurrency: FormControl<boolean>;
  autoFillExchangeRate: FormControl<boolean>;
};

@Component({
  selector: 'app-settings-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './settings-modal.html',
  styleUrls: ['./settings-modal.scss'],
})
export class SettingsModalComponent {
  private fb = inject(FormBuilder);
  private modalService = inject(ModalService);

  readonly settingsStore = inject(SettingsStore);
  readonly rateStore = inject(RateStore);

  form: FormGroup<SettingsFormControls>;

  constructor() {
    this.form = this.fb.nonNullable.group({
      baseCurrency: [this.settingsStore.baseCurrency()],
      showOriginalCurrency: [this.settingsStore.showOriginalCurrency()],
      autoFillExchangeRate: [this.settingsStore.autoFillExchangeRate()],
    });

    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe((values) => {
      this.settingsStore.updateSettings(values);
    });
  }

  openPatManagement(): void {
    this.modalService.open(PatManagementModalComponent);
  }

  close(): void {
    this.modalService.close();
  }
}