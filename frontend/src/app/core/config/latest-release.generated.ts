// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.2.0",
  "date": "2026-12-06",
  "title": {
    "zh-TW": "交易明細按月分組篩選與系統核心升級",
    "en": "Monthly Ledger Grouping, Search Filters & Core Upgrade"
  },
  "changes": {
    "zh-TW": [
      "交易明細新增按月份自動分組與單月筆數統計，回顧帳務紀錄更有條理",
      "新增交易關鍵字搜尋與類型篩選膠囊，可依備註、日期或買賣存提快速篩選並一鍵清除",
      "全面升級前端核心與帳號驗證架構，提升各頁面切換與圖表更新的整體流暢度"
    ],
    "en": [
      "Grouped asset transaction histories by month with per-month entry counts for clearer ledger review",
      "Added instant keyword search and transaction-type filter chips with a one-click reset when no entries match",
      "Upgraded the core web framework and sign-in integration for smoother navigation and snappier chart updates"
    ]
  }
};
