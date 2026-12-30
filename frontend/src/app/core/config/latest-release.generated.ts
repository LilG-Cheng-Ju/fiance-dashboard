// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.3.2",
  "date": "2026-12-30",
  "title": {
    "zh-TW": "帳本顯示修正與帳號停用管理",
    "en": "Ledger Fixes & Admin Account Controls"
  },
  "changes": {
    "zh-TW": [
      "修正歷史趨勢與資產摘要幣別顯示，並同步刷新刪除後的關聯現金餘額",
      "已過期個人存取金鑰不再佔用 20 筆配額，並於清單標示過期狀態",
      "管理後台新增停用與啟用帳號開關，停用時即時撤銷已授權連線"
    ],
    "en": [
      "Aligned trend and asset summary currency labels and refreshed linked cash balances after asset deletion",
      "Excluded expired personal access tokens from the 20-token quota and marked them clearly in the list",
      "Added admin controls to deactivate or reactivate accounts, revoking active OAuth connections immediately"
    ]
  }
};
