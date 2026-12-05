import { Asset } from '../../models/asset.model';

export interface AssetState {
  assets: Asset[];
  isLoading: boolean;
  error: string | null;
}

export const initialAssetState: AssetState = {
  assets: [],
  isLoading: false,
  error: null,
};

export interface AssetRuntime {
  loadSeq: number;
  mutationSeq: number;
  logoRefreshTimer: ReturnType<typeof setTimeout> | null;
}

export function createAssetRuntime(): AssetRuntime {
  return {
    loadSeq: 0,
    mutationSeq: 0,
    logoRefreshTimer: null,
  };
}
