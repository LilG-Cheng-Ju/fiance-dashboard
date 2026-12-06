/** Categorical RGB triplets decoupled from market polarity (red/green). */
export const ASSET_CONFIG = {
  STOCK: { rgb: '15, 40, 78' },
  CASH: { rgb: '100, 116, 139' },
  CRYPTO: { rgb: '124, 106, 158' },
  GOLD: { rgb: '140, 120, 81' },
  PENDING: { rgb: '100, 116, 139' },
  LIABILITY: { rgb: '154, 91, 37' },
  CREDIT_CARD: { rgb: '181, 124, 71' },
  DEFAULT: { rgb: '100, 116, 139' },
} as const;

type AssetKey = keyof typeof ASSET_CONFIG;

/** Resolve the categorical RGB triplet string for a given asset type key. */
export function getAssetRgb(type: string): string {
  const key = type.toUpperCase();
  if (key in ASSET_CONFIG) {
    return ASSET_CONFIG[key as AssetKey].rgb;
  }
  return ASSET_CONFIG.DEFAULT.rgb;
}
