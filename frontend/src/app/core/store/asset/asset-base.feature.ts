import { computed } from '@angular/core';
import {
  signalStoreFeature,
  withComputed,
  withProps,
  withState,
} from '@ngrx/signals';
import { AssetStatus, AssetType } from '../../models/asset.model';
import { AssetRuntime, AssetState, createAssetRuntime, initialAssetState } from './asset.state';

/** Base state, runtime trackers, and derived asset selectors for AssetStore. */
export function withAssetBase() {
  return signalStoreFeature(
    withState(initialAssetState),
    withProps(() => ({
      _runtime: createAssetRuntime(),
    })),
    withComputed(({ assets }) => {
      const activeAssets = computed(() =>
        assets().filter((a) => a.status === AssetStatus.ACTIVE),
      );

      return {
        activeAssets,
        archivedAssets: computed(() =>
          assets().filter((a) => a.status === AssetStatus.ARCHIVED),
        ),
        cashAssets: computed(() =>
          activeAssets().filter((a) => a.asset_type === AssetType.CASH),
        ),
        stockAssets: computed(() =>
          activeAssets().filter((a) => a.asset_type === AssetType.STOCK),
        ),
        cryptoAssets: computed(() =>
          activeAssets().filter((a) => a.asset_type === AssetType.CRYPTO),
        ),
        goldAssets: computed(() =>
          activeAssets().filter((a) => a.asset_type === AssetType.GOLD),
        ),
        liabilityAssets: computed(() =>
          activeAssets().filter((a) =>
            [AssetType.LIABILITY, AssetType.CREDIT_CARD].includes(a.asset_type),
          ),
        ),
        pendingAssets: computed(() =>
          activeAssets().filter((a) => a.asset_type === AssetType.PENDING),
        ),
        totalCostBasis: computed(() =>
          assets()
            .filter((a) => a.include_in_net_worth && a.status === AssetStatus.ACTIVE)
            .reduce((sum, asset) => sum + asset.book_value, 0),
        ),
        hasAssets: computed(() => assets().length > 0),
      };
    }),
  );
}

export interface AssetBaseFeature {
  state: AssetState;
  props: {
    _runtime: AssetRuntime;
  };
}
