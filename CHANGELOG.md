# Changelog

<!-- Auto-generated from releases.json. Run `node scripts/sync-releases.mjs` after editing releases.json. -->

## v2.1.1 (2026-12-06) — 台股上櫃報價快取與刷新穩定度修正
*Taiwan OTC Quote Caching & Refresh Reliability Fix*

- 修復台股上櫃標的（如 00679B、8099）報價快取未命中與連帶連線異常問題，提升報價查詢成功率與回應速度
- 消除手動重新整理時重複送出報價請求的情況，大幅降低畫面出現限流或逾時提示的機率
- 更新匯率時僅查詢目前持有的外幣資產，避免已結清的歷史資產拖慢刷新速度

## v2.1.0 (2026-12-06) — 全新品牌 Growpilot、鋼藍視覺改版與操作體驗升級
*Growpilot Rebrand, Steel Blue Redesign & UX Upgrade*

- 正式更名為 Growpilot 並換上全新深藍圓環 G 圖示，修正手機主畫面捷徑黑底與分頁圖示顯示
- 全面改版為克制鋼藍風格，新增深藍總資產淨值主卡、即時資產佔比條，並精簡桌機頂欄與手機底部操作列
- 修正多幣別圓餅圖符號與報價過期提示，將隱私遮罩延伸至圖表，並全面改用應用內確認對話框與完整鍵盤操作

## v2.0.2 (2026-12-06) — AI 助理雙介面整合、個人權杖權限與體驗優化
*AI Assistant Tabs, Scoped Tokens & UX Polish*

- AI 助理設定改為「MCP 桌面工具」與「ChatGPT 助理」雙分頁，提供一鍵複製連線提示詞與 OpenAPI Schema
- 建立個人權杖支援預設唯讀或完整讀寫權限、效期設定與行內撤銷確認，並擴充即時報價、匯率與資料刪除工具
- 精簡右上角頭像選單，點選底部版本號即可直接檢視更新紀錄，同時強化帳號與資料安全保護

## v2.0.1 (2026-12-05) — 雲端資料庫連線與部署穩定度修正
*Cloud Database Connectivity & Deployment Fix*

- 補齊新版雲端資料庫連線驅動支援，確保後端服務升級與自動遷移順暢啟動
- 完善雲端部署權限說明，讓前後端自動發版流程更穩定可靠

## v2.0.0 (2026-12-05) — AI 助理連線、更新通知與安全強化
*AI Assistant Access, Updates & Security*

- 設定頁可建立個人權杖與 AI 連線，讓遠端助理安全存取資產資訊
- 頭像選單可查閱版本更新紀錄，有新版本時會顯示即時更新提示
- 強化帳號權限控管與資料保護機制，並提升頁面載入與操作穩定度

## v0.8.1-beta (2026-03-13) — 首頁新增資產趨勢圖表
*Dashboard Net-Worth Trend Chart*

- 首頁新增淨資產歷史趨勢圖表，支援切換不同時間區間檢視變化
- 自動記錄每日資產淨值快照，協助追蹤各類資產配置與長期成長
