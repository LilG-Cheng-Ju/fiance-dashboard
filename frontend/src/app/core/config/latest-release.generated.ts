// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.3.4",
  "date": "2026-12-30",
  "title": {
    "zh-TW": "帳號安全強化與後端核心升級",
    "en": "Account Security & Core Upgrade"
  },
  "changes": {
    "zh-TW": [
      "停用帳號時同步撤銷個人存取金鑰，重新啟用後舊金鑰不再有效",
      "升級後端安全與日誌遮罩核心，強化錯誤紀錄保護與連線穩定度"
    ],
    "en": [
      "Deactivating an account now revokes personal access tokens too, preventing reuse after reactivation",
      "Upgraded backend security and log redaction to better protect credentials and service stability"
    ]
  }
};
