// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.1.1",
  "date": "2026-12-06",
  "title": {
    "zh-TW": "台股上櫃報價快取與刷新穩定度修正",
    "en": "Taiwan OTC Quote Caching & Refresh Reliability Fix"
  },
  "changes": {
    "zh-TW": [
      "修復台股上櫃標的（如 00679B、8099）報價快取未命中與連帶連線異常問題，提升報價查詢成功率與回應速度",
      "消除手動重新整理時重複送出報價請求的情況，大幅降低畫面出現限流或逾時提示的機率",
      "更新匯率時僅查詢目前持有的外幣資產，避免已結清的歷史資產拖慢刷新速度"
    ],
    "en": [
      "Fixed quote caching and lookup reliability for Taiwan OTC stocks and ETFs (such as 00679B and 8099) for faster, more stable updates",
      "Eliminated duplicate quote requests during manual dashboard refreshes to prevent temporary rate-limit or timeout notices",
      "Limited exchange-rate refreshes to currently active foreign-currency assets so closed holdings no longer slow down updates"
    ]
  }
};
