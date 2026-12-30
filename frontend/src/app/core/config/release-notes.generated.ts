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
  },
  {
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
  },
  {
    "version": "2.3.2",
    "date": "2026-12-30",
    "title": {
      "zh-TW": "帳本顯示修正與帳號停用管理",
      "en": "Ledger Fixes & Admin Account Controls"
    },
    "changes": {
      "zh-TW": [
        "修正歷史趨勢與資產摘要幣別顯示，並同步刷新刪除後的關聯現金餘額",
        "已過期個人存取金鑰不再佔用 20 筆配額，並於清單標示過期狀態",
        "管理後台新增停用與啟用帳號開關，停用時即時撤銷已授權連線"
      ],
      "en": [
        "Aligned trend and asset summary currency labels and refreshed linked cash balances after asset deletion",
        "Excluded expired personal access tokens from the 20-token quota and marked them clearly in the list",
        "Added admin controls to deactivate or reactivate accounts, revoking active OAuth connections immediately"
      ]
    }
  },
  {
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
  },
  {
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
  },
  {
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
  },
  {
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
  },
  {
    "version": "2.2.2",
    "date": "2026-12-08",
    "title": {
      "zh-TW": "帳務精度升級、匯率防護與安全強化",
      "en": "Ledger Precision, FX Guards & Security"
    },
    "changes": {
      "zh-TW": [
        "外幣匯率暫無法取得時會主動提示重試，不再以錯誤匯率灌入淨值",
        "全面提升帳本金額、零股與外幣匯率計算精度，並修正歸零資產損益統計",
        "強化交易買賣方向與異常報價防呆，同時補齊網站與介面存取安全防護"
      ],
      "en": [
        "Warn and offer retry when exchange rates are unavailable instead of inflating net worth",
        "Upgraded balance, fractional share, and exchange-rate precision while fixing zero-value asset PnL calculations",
        "Added stricter buy/sell and quote validation alongside stronger web and API security headers"
      ]
    }
  },
  {
    "version": "2.2.1",
    "date": "2026-12-08",
    "title": {
      "zh-TW": "主題防閃爍、介面細節與明細單位優化",
      "en": "Flash-Free Themes, Contrast & Ledger Units"
    },
    "changes": {
      "zh-TW": [
        "深色模式重整不再閃白，系統切換深淺色時趨勢圖表也會即時同步",
        "拉開淺色文字與深色按鈕層次，並統一對話框與確認視窗的彈出動畫",
        "交易明細改依股票、黃金與加密貨幣顯示自然量詞，並精簡淨值卡文案"
      ],
      "en": [
        "Eliminated dark-mode startup flashes and kept trend chart colors synced with system theme changes",
        "Improved text contrast hierarchy, dark-mode button distinction, and unified dialog entry animations",
        "Replaced generic ledger units with natural stock, gold, and crypto units and refined copy"
      ]
    }
  },
  {
    "version": "2.2.0",
    "date": "2026-12-07",
    "title": {
      "zh-TW": "深淺主題切換、月別篩選與帳務準確度",
      "en": "Theme Switching, Ledger Filters & Accounting"
    },
    "changes": {
      "zh-TW": [
        "支援淺色、深色與跟隨系統主題，頭像選單可即時切換預覽",
        "交易明細新增按月分組、搜尋與類型篩選，圓餅圖右上角可展開明細",
        "修正超賣、刪除資產扣款回滾與匯率異常保護，帳務與淨值統計更準確"
      ],
      "en": [
        "Added light, dark, and system themes with instant preview from the account menu",
        "Added monthly ledger grouping, search filters, and a header toggle for chart breakdown tables",
        "Hardened oversell checks, funding rollbacks, and exchange-rate error handling for more accurate balances"
      ]
    }
  },
  {
    "version": "2.1.1",
    "date": "2026-12-06",
    "title": {
      "zh-TW": "台股上櫃報價快取與刷新穩定度修正",
      "en": "Taiwan OTC Quote Caching & Refresh Reliability Fix"
    },
    "changes": {
      "zh-TW": [
        "修復台股上櫃標的（如 00679B、8099）報價快取未命中與連帶連線異常問題，提升報價查詢成功率與回應速度",
        "消除手動重新整理時重複送出報價請求的情況，大幅降低畫面出現限流或逾時提示的機率",
        "更新匯率時僅查詢目前持有的外幣資產，避免已結清的歷史資產拖慢刷新速度"
      ],
      "en": [
        "Fixed quote caching and lookup reliability for Taiwan OTC stocks and ETFs (such as 00679B and 8099) for faster, more stable updates",
        "Eliminated duplicate quote requests during manual dashboard refreshes to prevent temporary rate-limit or timeout notices",
        "Limited exchange-rate refreshes to currently active foreign-currency assets so closed holdings no longer slow down updates"
      ]
    }
  },
  {
    "version": "2.1.0",
    "date": "2026-12-06",
    "title": {
      "zh-TW": "全新品牌 Growpilot、鋼藍視覺改版與操作體驗升級",
      "en": "Growpilot Rebrand, Steel Blue Redesign & UX Upgrade"
    },
    "changes": {
      "zh-TW": [
        "正式更名為 Growpilot 並換上全新深藍圓環 G 圖示，修正手機主畫面捷徑黑底與分頁圖示顯示",
        "全面改版為克制鋼藍風格，新增深藍總資產淨值主卡、即時資產佔比條，並精簡桌機頂欄與手機底部操作列",
        "修正多幣別圓餅圖符號與報價過期提示，將隱私遮罩延伸至圖表，並全面改用應用內確認對話框與完整鍵盤操作"
      ],
      "en": [
        "Rebranded to Growpilot with a new deep-navy G-Ring app icon, fixing mobile home-screen backgrounds and browser favicons",
        "Redesigned the interface in Steel Blue with a dark-navy Net Worth card, live allocation bar, and lighter desktop/mobile navigation",
        "Fixed multi-currency pie labels and stale quote alerts, extended privacy mode to charts, and replaced browser popups with in-app dialogs"
      ]
    }
  },
  {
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
  },
  {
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
  },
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
