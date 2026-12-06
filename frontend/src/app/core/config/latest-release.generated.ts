// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.0.2",
  "date": "2026-12-06",
  "title": {
    "zh-TW": "AI 助理雙介面整合、個人權杖權限與體驗優化",
    "en": "AI Assistant Tabs, Scoped Tokens & UX Polish"
  },
  "changes": {
    "zh-TW": [
      "AI 助理設定改為「MCP 桌面工具」與「ChatGPT 助理」雙分頁，提供一鍵複製連線提示詞與 OpenAPI Schema",
      "建立個人權杖支援預設唯讀或完整讀寫權限、效期設定與行內撤銷確認，並擴充即時報價、匯率與資料刪除工具",
      "精簡右上角頭像選單，點選底部版本號即可直接檢視更新紀錄，同時強化帳號與資料安全保護"
    ],
    "en": [
      "Redesigned AI assistant setup into MCP Desktop and ChatGPT Assistant tabs with one-click prompts and curated OpenAPI schema",
      "Added Read-Only/Full-Access presets, optional expiry, and inline revoke confirmation for API tokens, plus live quote, FX, and delete MCP tools",
      "Streamlined the account menu by opening release notes directly from the version footer, alongside account and data security hardening"
    ]
  }
};
