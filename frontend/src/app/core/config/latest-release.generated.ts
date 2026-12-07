// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.2.0",
  "date": "2026-12-07",
  "title": {
    "zh-TW": "深淺主題切換、月別篩選與帳務準確度",
    "en": "Theme Switching, Ledger Filters & Accounting"
  },
  "changes": {
    "zh-TW": [
      "支援淺色、深色與跟隨系統主題，頭像選單可即時切換預覽",
      "交易明細新增按月分組、搜尋與類型篩選，圓餅圖右上角可展開明細",
      "修正超賣、刪除資產扣款回滾與匯率異常保護，帳務與淨值統計更準確"
    ],
    "en": [
      "Added light, dark, and system themes with instant preview from the account menu",
      "Added monthly ledger grouping, search filters, and a header toggle for chart breakdown tables",
      "Hardened oversell checks, funding rollbacks, and exchange-rate error handling for more accurate balances"
    ]
  }
};
