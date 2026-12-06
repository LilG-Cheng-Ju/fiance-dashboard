import { Component, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { getAssetRgb } from '../../core/config/asset.config';
import { ModalService } from '../../core/services/modal.service';
import { AuthStore } from '../../core/store/auth.store';
import { MarketAssetFormComponent } from '../forms/market-asset-form';
import { SimpleAssetFormComponent, SimpleAssetFormData } from '../forms/simple-asset-form';
import { FriendCodePromptComponent } from './friend-code-prompt';

interface AssetOption {
  type: string;
  label: string;
  icon: string;
  rgb: string;
}

const SIMPLE_ASSET_TYPES = ['CASH', 'PENDING', 'LIABILITY', 'CREDIT_CARD'];
const MARKET_ASSET_TYPES = ['STOCK', 'CRYPTO', 'GOLD'];
const PREMIUM_ASSET_TYPES = ['CRYPTO', 'GOLD', 'PENDING', 'CREDIT_CARD'];

@Component({
  selector: 'app-asset-type-picker',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './asset-type-picker.html',
  styleUrls: ['./asset-type-picker.scss'],
})
export class AssetTypePickerComponent {
  private modalService = inject(ModalService);
  readonly authStore = inject(AuthStore);

  data = input<unknown>(null);

  options: AssetOption[] = [
    { type: 'CASH', label: '現金 / 存款', icon: 'account_balance_wallet', rgb: getAssetRgb('CASH') },
    { type: 'STOCK', label: '股票 / 基金', icon: 'ssid_chart', rgb: getAssetRgb('STOCK') },
    { type: 'CRYPTO', label: '加密貨幣', icon: 'currency_bitcoin', rgb: getAssetRgb('CRYPTO') },
    { type: 'GOLD', label: '黃金 / 貴金屬', icon: 'diamond', rgb: getAssetRgb('GOLD') },
    { type: 'PENDING', label: '待結算 / 代墊', icon: 'pending_actions', rgb: getAssetRgb('PENDING') },
    { type: 'LIABILITY', label: '貸款 / 負債', icon: 'real_estate_agent', rgb: getAssetRgb('LIABILITY') },
    { type: 'CREDIT_CARD', label: '信用卡', icon: 'credit_card', rgb: getAssetRgb('CREDIT_CARD') },
  ];

  isLocked(type: string): boolean {
    if (this.authStore.hasPremiumAccess()) return false;
    return PREMIUM_ASSET_TYPES.includes(type);
  }

  close(): void {
    this.modalService.close();
  }

  openUpgrade(): void {
    this.modalService.close();
    this.modalService.open(FriendCodePromptComponent);
  }

  selectType(type: string): void {
    if (this.isLocked(type)) {
      if (confirm('此為進階資產類型 (加密貨幣、黃金、待結算、信用卡)。\n是否立即輸入序號解鎖？')) {
        this.openUpgrade();
      }
      return;
    }

    this.modalService.close();

    if (SIMPLE_ASSET_TYPES.includes(type)) {
      this.modalService.open<SimpleAssetFormData>(SimpleAssetFormComponent, { assetType: type });
    } else if (MARKET_ASSET_TYPES.includes(type)) {
      this.modalService.open<SimpleAssetFormData>(MarketAssetFormComponent, { assetType: type });
    }
  }
}