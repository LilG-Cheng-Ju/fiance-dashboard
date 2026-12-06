// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.0.0",
  "date": "2026-12-05",
  "title": {
    "zh-TW": "AI 助理連線、更新通知與安全強化",
    "en": "AI Assistant Access, Updates & Security"
  },
  "changes": {
    "zh-TW": [
      "設定頁可建立個人權杖與 AI 連線，讓遠端助理安全存取資產資訊",
      "頭像選單可查閱版本更新紀錄，有新版本時會顯示即時更新提示",
      "強化帳號權限控管與資料保護機制，並提升頁面載入與操作穩定度"
    ],
    "en": [
      "Manage Personal API Tokens and remote AI assistant access directly from Settings",
      "View release history in the account menu with non-blocking update prompts",
      "Strengthened account security checks, data reliability, and overall page responsiveness"
    ]
  }
};
