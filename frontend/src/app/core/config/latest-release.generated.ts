// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.2.2",
  "date": "2026-12-08",
  "title": {
    "zh-TW": "帳務精度升級、匯率防護與安全強化",
    "en": "Ledger Precision, FX Guards & Security"
  },
  "changes": {
    "zh-TW": [
      "外幣匯率暫無法取得時會主動提示重試，不再以錯誤匯率灌入淨值",
      "全面提升帳本金額、零股與外幣匯率計算精度，並修正歸零資產損益統計",
      "強化交易買賣方向與異常報價防呆，同時補齊網站與介面存取安全防護"
    ],
    "en": [
      "Warn and offer retry when exchange rates are unavailable instead of inflating net worth",
      "Upgraded balance, fractional share, and exchange-rate precision while fixing zero-value asset PnL calculations",
      "Added stricter buy/sell and quote validation alongside stronger web and API security headers"
    ]
  }
};
