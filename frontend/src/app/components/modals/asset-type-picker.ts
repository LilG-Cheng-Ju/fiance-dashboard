import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ModalService } from '../../core/services/modal.service';
import { AuthStore } from '../../core/store/auth.store';
import { MarketAssetFormComponent } from '../forms/market-asset-form';
import { SimpleAssetFormComponent, SimpleAssetFormData } from '../forms/simple-asset-form';
import { FriendCodePromptComponent } from './friend-code-prompt';

interface AssetOption {
  type: string;
  label: string;
  icon: string;
}

const SIMPLE_ASSET_TYPES = ['CASH', 'PENDING', 'LIABILITY', 'CREDIT_CARD'];
const MARKET_ASSET_TYPES = ['STOCK', 'CRYPTO', 'GOLD'];
const PREMIUM_ASSET_TYPES = ['CRYPTO', 'GOLD', 'PENDING', 'CREDIT_CARD'];

@Component({
  selector: 'app-asset-type-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [],
  templateUrl: './asset-type-picker.html',
  styleUrls: ['./asset-type-picker.scss'],
})
export class AssetTypePickerComponent {
  private readonly modalService = inject(ModalService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  readonly authStore = inject(AuthStore);

  readonly data = input<unknown>(null);

  readonly options: AssetOption[] = [
    { type: 'CASH', label: '現金 / 存款', icon: 'account_balance_wallet' },
    { type: 'STOCK', label: '股票 / 基金', icon: 'ssid_chart' },
    { type: 'CRYPTO', label: '加密貨幣', icon: 'currency_bitcoin' },
    { type: 'GOLD', label: '黃金 / 貴金屬', icon: 'diamond' },
    { type: 'PENDING', label: '待結算 / 代墊', icon: 'pending_actions' },
    { type: 'LIABILITY', label: '貸款 / 負債', icon: 'real_estate_agent' },
    { type: 'CREDIT_CARD', label: '信用卡', icon: 'credit_card' },
  ];

  isLocked(type: string): boolean {
    if (this.authStore.hasPremiumAccess()) {
      return false;
    }
    return PREMIUM_ASSET_TYPES.includes(type);
  }

  close(): void {
    this.modalService.close();
  }

  openUpgrade(): void {
    this.modalService.close();
    this.modalService.open(FriendCodePromptComponent);
  }

  async selectType(type: string): Promise<void> {
    if (this.isLocked(type)) {
      const shouldUpgrade = await this.confirmDialog.openConfirm({
        title: '進階資產類型',
        message: '加密貨幣、黃金、待結算與信用卡屬於進階資產類型。是否立即輸入序號解鎖？',
        confirmText: '輸入序號解鎖',
        cancelText: '取消',
        tone: 'primary',
      });
      if (shouldUpgrade) {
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
