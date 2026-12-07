// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.2.1",
  "date": "2026-12-08",
  "title": {
    "zh-TW": "主題防閃爍、介面細節與明細單位優化",
    "en": "Flash-Free Themes, Contrast & Ledger Units"
  },
  "changes": {
    "zh-TW": [
      "深色模式重整不再閃白，系統切換深淺色時趨勢圖表也會即時同步",
      "拉開淺色文字與深色按鈕層次，並統一對話框與確認視窗的彈出動畫",
      "交易明細改依股票、黃金與加密貨幣顯示自然量詞，並精簡淨值卡文案"
    ],
    "en": [
      "Eliminated dark-mode startup flashes and kept trend chart colors synced with system theme changes",
      "Improved text contrast hierarchy, dark-mode button distinction, and unified dialog entry animations",
      "Replaced generic ledger units with natural stock, gold, and crypto units and refined copy"
    ]
  }
};
