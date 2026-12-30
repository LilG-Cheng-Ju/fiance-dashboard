import { inject } from '@angular/core';
import { patchState, signalStoreFeature, type, withMethods } from '@ngrx/signals';
import { firstValueFrom } from 'rxjs';
import { AssetCreate, AssetType, AssetUpdate } from '../../models/asset.model';
import { AssetService } from '../../services/asset.service';
import { extractErrorMessage } from '../../utils/error.utils';
import { AssetBaseFeature } from './asset-base.feature';
import { initialAssetState } from './asset.state';

const LOGO_BACKFILL_TYPES: readonly AssetType[] = [
  AssetType.STOCK,
  AssetType.CRYPTO,
  AssetType.GOLD,
];

/** Sequence-guarded async CRUD mutations and reset lifecycle for AssetStore. */
export function withAssetMutations() {
  return signalStoreFeature(
    type<AssetBaseFeature>(),
    withMethods((store, assetService = inject(AssetService)) => ({
      async loadAssets(): Promise<void> {
        const seq = ++store._runtime.loadSeq;
        patchState(store, { isLoading: true, error: null });

        try {
          const assets = await firstValueFrom(assetService.getAssets());
          if (seq !== store._runtime.loadSeq) {
            return;
          }
          patchState(store, { assets, isLoading: false });
        } catch (err: unknown) {
          if (seq !== store._runtime.loadSeq) {
            return;
          }
          patchState(store, {
            isLoading: false,
            error: extractErrorMessage(err, 'Failed to load assets'),
          });
        }
      },

      async addAsset(newAssetData: AssetCreate): Promise<void> {
        const mutSeq = ++store._runtime.mutationSeq;
        const loadSeqAtStart = store._runtime.loadSeq;
        patchState(store, { isLoading: true, error: null });

        try {
          const newAsset = await firstValueFrom(assetService.addAsset(newAssetData));
          if (loadSeqAtStart !== store._runtime.loadSeq) {
            return;
          }

          if (newAssetData.source_asset_id) {
            // Re-fetch when linked to a funding account so its deducted balance updates in sync.
            const assets = await firstValueFrom(assetService.getAssets());
            if (loadSeqAtStart !== store._runtime.loadSeq) {
              return;
            }
            patchState(store, (state) => ({
              assets,
              isLoading: mutSeq === store._runtime.mutationSeq ? false : state.isLoading,
            }));
            return;
          }

          patchState(store, (state) => ({
            assets: [...state.assets, newAsset],
            isLoading: mutSeq === store._runtime.mutationSeq ? false : state.isLoading,
          }));

          if (LOGO_BACKFILL_TYPES.includes(newAssetData.asset_type)) {
            if (store._runtime.logoRefreshTimer) {
              clearTimeout(store._runtime.logoRefreshTimer);
            }
            const refreshLoadSeq = store._runtime.loadSeq;
            // Background worker populates company logos asynchronously shortly after creation.
            store._runtime.logoRefreshTimer = setTimeout(() => {
              store._runtime.logoRefreshTimer = null;
              void firstValueFrom(assetService.getAssets())
                .then((assets) => {
                  if (refreshLoadSeq === store._runtime.loadSeq) {
                    patchState(store, { assets });
                  }
                })
                .catch((err: unknown) => {
                  console.error('Silent logo refresh failed', err);
                });
            }, 5000);
          }
        } catch (err: unknown) {
          if (
            loadSeqAtStart !== store._runtime.loadSeq ||
            mutSeq !== store._runtime.mutationSeq
          ) {
            return;
          }
          patchState(store, {
            isLoading: false,
            error: extractErrorMessage(err, 'Failed to add asset'),
          });
        }
      },

      async updateAsset({ id, data }: { id: number; data: AssetUpdate }): Promise<void> {
        const mutSeq = ++store._runtime.mutationSeq;
        const loadSeqAtStart = store._runtime.loadSeq;
        patchState(store, { isLoading: true, error: null });

        try {
          const updatedAsset = await firstValueFrom(assetService.updateAsset(id, data));
          if (loadSeqAtStart !== store._runtime.loadSeq) {
            return;
          }
          patchState(store, (state) => ({
            assets: state.assets.map((a) => (a.id === id ? updatedAsset : a)),
            isLoading: mutSeq === store._runtime.mutationSeq ? false : state.isLoading,
          }));
        } catch (err: unknown) {
          if (
            loadSeqAtStart !== store._runtime.loadSeq ||
            mutSeq !== store._runtime.mutationSeq
          ) {
            return;
          }
          patchState(store, {
            isLoading: false,
            error: extractErrorMessage(err, 'Failed to update asset'),
          });
        }
      },

      async deleteAsset(id: number): Promise<void> {
        const mutSeq = ++store._runtime.mutationSeq;
        const loadSeqAtStart = store._runtime.loadSeq;
        patchState(store, { isLoading: true, error: null });

        try {
          await firstValueFrom(assetService.deleteAsset(id));
          if (loadSeqAtStart !== store._runtime.loadSeq) {
            return;
          }

          try {
            // Re-fetch so linked funding cash accounts rolled back on delete reflect updated balances.
            const assets = await firstValueFrom(assetService.getAssets());
            if (loadSeqAtStart !== store._runtime.loadSeq) {
              return;
            }
            patchState(store, (state) => ({
              assets,
              isLoading: mutSeq === store._runtime.mutationSeq ? false : state.isLoading,
            }));
          } catch (refreshErr: unknown) {
            if (loadSeqAtStart !== store._runtime.loadSeq) {
              return;
            }
            patchState(store, (state) => ({
              assets: state.assets.filter((a) => a.id !== id),
              isLoading: mutSeq === store._runtime.mutationSeq ? false : state.isLoading,
              error:
                mutSeq === store._runtime.mutationSeq
                  ? extractErrorMessage(refreshErr, 'Failed to refresh assets')
                  : state.error,
            }));
          }
        } catch (err: unknown) {
          if (
            loadSeqAtStart !== store._runtime.loadSeq ||
            mutSeq !== store._runtime.mutationSeq
          ) {
            return;
          }
          patchState(store, {
            isLoading: false,
            error: extractErrorMessage(err, 'Failed to delete asset'),
          });
        }
      },

      reset(): void {
        store._runtime.loadSeq += 1;
        store._runtime.mutationSeq += 1;
        if (store._runtime.logoRefreshTimer) {
          clearTimeout(store._runtime.logoRefreshTimer);
          store._runtime.logoRefreshTimer = null;
        }
        patchState(store, initialAssetState);
      },
    })),
  );
}
