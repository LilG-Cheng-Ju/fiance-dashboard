// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.3.1",
  "date": "2026-12-30",
  "title": {
    "zh-TW": "設定與 AI 連線介面優化",
    "en": "Refined Settings & AI Connections UI"
  },
  "changes": {
    "zh-TW": [
      "修正行動版系統設定換行擠壓，台美股漲跌配色改為一鍵滑動切換並即時預覽",
      "簡化 AI 連線分頁與平台設定指南，改以品牌圖示與精簡步驟呈現",
      "改版已連線應用與存取金鑰清單，資訊閱讀更清爽且切換分頁不跳動"
    ],
    "en": [
      "Fixed narrow mobile wrapping in Settings and added a sliding market color switch with live preview",
      "Streamlined AI Connections with brand icons, scrollable platform tabs, and concise setup steps",
      "Simplified connected apps and access token lists for cleaner scanning without tab layout shifts"
    ]
  }
};
