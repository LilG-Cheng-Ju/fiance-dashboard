// Auto-generated from root releases.json via `node scripts/sync-releases.mjs`.
// Do not edit manually.

export interface LocalizedText {
  readonly 'zh-TW': string;
  readonly en: string;
}

export interface LocalizedChanges {
  readonly 'zh-TW': readonly string[];
  readonly en: readonly string[];
}

export interface ReleaseNoteEntry {
  readonly version: string;
  readonly date: string;
  readonly title: LocalizedText;
  readonly changes: LocalizedChanges;
}

export const RELEASE_NOTES: readonly ReleaseNoteEntry[] = [
  {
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
  },
  {
    "version": "0.8.1-beta",
    "date": "2026-03-13",
    "title": {
      "zh-TW": "首頁新增資產趨勢圖表",
      "en": "Dashboard Net-Worth Trend Chart"
    },
    "changes": {
      "zh-TW": [
        "首頁新增淨資產歷史趨勢圖表，支援切換不同時間區間檢視變化",
        "自動記錄每日資產淨值快照，協助追蹤各類資產配置與長期成長"
      ],
      "en": [
        "Added a net-worth trend chart on the dashboard with selectable time ranges",
        "Recorded daily asset snapshots to track portfolio allocation and growth over time"
      ]
    }
  }
];
