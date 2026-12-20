// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.2.4",
  "date": "2026-12-21",
  "title": {
    "zh-TW": "修正個人存取權杖建立流程",
    "en": "Personal API Token Creation Fix"
  },
  "changes": {
    "zh-TW": [
      "修正建立個人存取權杖時誤觸發頁面重新整理，確保金鑰能直接複製保存",
      "強化空白名稱防呆驗證，送出前即時提示錯誤而不關閉設定視窗"
    ],
    "en": [
      "Fixed token creation prematurely reloading the dashboard so new tokens stay visible for copying",
      "Kept the token dialog open with inline validation messages when submitting an empty name"
    ]
  }
};
