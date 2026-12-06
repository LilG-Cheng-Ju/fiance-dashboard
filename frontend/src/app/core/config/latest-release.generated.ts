// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.0.1",
  "date": "2026-12-05",
  "title": {
    "zh-TW": "雲端資料庫連線與部署穩定度修正",
    "en": "Cloud Database Connectivity & Deployment Fix"
  },
  "changes": {
    "zh-TW": [
      "補齊新版雲端資料庫連線驅動支援，確保後端服務升級與自動遷移順暢啟動",
      "完善雲端部署權限說明，讓前後端自動發版流程更穩定可靠"
    ],
    "en": [
      "Added PostgreSQL psycopg v3 driver and connection-pooler compatibility for cloud startup",
      "Updated cloud deployment permission guides for smoother automated releases"
    ]
  }
};
