// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Keeps the initial bundle lean by importing only the newest release entry.
// Do not edit manually.

import { ReleaseNoteEntry } from './release-notes.generated';

export const LATEST_RELEASE_NOTE: ReleaseNoteEntry = {
  "version": "2.2.3",
  "date": "2026-12-08",
  "title": {
    "zh-TW": "介面元件統一與外部連線穩定度提升",
    "en": "Unified Controls & Connection Stability"
  },
  "changes": {
    "zh-TW": [
      "統一全站下拉選單箭頭與開關樣式，亮暗色比例更協調",
      "簡化結清與權杖設定表單互動，操作狀態更即時穩定",
      "優化外部整合查詢時的資料庫連線釋放，降低高併發等待"
    ],
    "en": [
      "Unified dropdown arrows and toggle switches across all modals for balanced light and dark themes",
      "Streamlined settlement and token management forms for more consistent input behavior",
      "Released authentication database connections earlier during external queries to prevent pool contention"
    ]
  }
};
