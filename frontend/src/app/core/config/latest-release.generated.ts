// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.3.3",
  "date": "2026-12-30",
  "title": {
    "zh-TW": "行動版介面與切換體驗優化",
    "en": "Mobile UI & Toggle Polish"
  },
  "changes": {
    "zh-TW": [
      "調整全站滑動切換列高度比例，手機操作更輕巧協調",
      "重整 AI 連線存取金鑰建立表單順序，選項與按鈕更清楚好按",
      "優化管理後台手機卡片版面與篩選列，不需左右滑動即可管理帳號"
    ],
    "en": [
      "Slimmed sliding toggle controls across the app for cleaner mobile and desktop proportions",
      "Reorganized AI access token creation into a clear step-by-step form with aligned options",
      "Redesigned mobile user management into responsive cards with clean filters and full actions"
    ]
  }
};
