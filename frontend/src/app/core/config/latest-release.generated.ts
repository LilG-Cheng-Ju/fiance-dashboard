// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.3.0",
  "date": "2026-12-29",
  "title": {
    "zh-TW": "支援 AI 助理 OAuth 授權",
    "en": "OAuth Sign-In for AI Assistants"
  },
  "changes": {
    "zh-TW": [
      "支援 AI 助理透過 OAuth 一鍵授權連線，免手動複製長期金鑰",
      "新增授權確認頁與已連線管理面板，可自選權限並隨時一鍵撤銷",
      "升級後端共用安全核心與連線防護，提升帳號授權與限流穩定度"
    ],
    "en": [
      "Connect AI assistants via one-click OAuth sign-in without copying long-lived API tokens",
      "Review and customize permissions on the consent page and revoke connected apps in Settings",
      "Upgraded shared security core and proxy rate limiting for stronger account protection"
    ]
  }
};
