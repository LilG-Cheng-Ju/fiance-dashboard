import { signalStore } from '@ngrx/signals';
import { withAssetBase } from './asset/asset-base.feature';
import { withAssetMutations } from './asset/asset-mutations.feature';

/** SignalStore managing user assets, category filters, and sequence-guarded mutations. */
export const AssetStore = signalStore(
  { providedIn: 'root' },
  withAssetBase(),
  withAssetMutations(),
);