# Growpilot Design System（方案 A：克制鋼藍 / Precision Steel Blue）

> 本文件為 Growpilot（資產與投資組合終端）前端視覺、設計權杖（Design Tokens）、圖表規範、互動微體驗（Micro-UX）與無障礙（WCAG 2.2 AA）的單一事實來源（Single Source of Truth）。所有前端重構與新功能開發皆須嚴格遵守本文件與全域 `dev-ui` 規範。

---

## 1. Surface Mode & Aesthetic Thesis

- **Primary Mode**：`Operate`
- **Domain Thesis**：冷靜、精準、克制的私人銀行與個人資產終端機體驗。版面優先服務「淨值掃描、多幣別精算、損益核對與資產分類檢視」，不引入行銷式 Hero、裝飾曲線或過度圓潤的消費級視覺噪音。
- **Suite Spine（與 Tripilot 共用家族設計語彙）**：
  - **階層圓角**：採用 `5px / 7px / 12px / 16px / 9999px`（`--radius-xs` 至 `--radius-pill`），內層元件圓角恆小於外層容器，讓膠囊、按鈕與輸入框能整齊嵌合於卡片與對話框內。
  - **表面策略**：靜止層級採 `1px` Hairline 邊框為主，搭配極輕微底襯陰影；浮動層（Modal / Overlay / Menu）採明確浮層陰影，禁止於靜止卡片堆疊大面積擴散陰影或厚彩色左邊框條。
  - **60 / 30 / 10 視覺預算**：約 `60%` 冷霧灰主畫布、`30%` 表面與結構容器、`10%`（或更低）克制鋼藍強調色與語意提示；所有畫面先以灰階驗證大小、字重與間距層級，確認清晰後才上色。
  - **數字與字重紀律**：所有金額、報酬率、匯率、數量、日期與圖表座標軸一律套用 `font-variant-numeric: tabular-nums`；字重上限為 `600`（正文 `400`、標籤／次要操作 `500`、標題／主 CTA／選中態 `600`），嚴禁使用 `700`/`800`/`bold`。
  - **3-Way 主題與精簡版號溝通**：支援 `light | dark | system` 三段式主題切換，採兩層 CSP-safe 零閃爍（Zero-FOUC）啟動機制：於 `<head>` 同步載入同源 `<script src="theme-init.js"></script>`（零 inline `<script>`）預先套用 `data-theme` 與 `<meta name="theme-color">`，再由 `provideAppInitializer` 與 `ThemeService` 接手響應式狀態並追蹤 `prefers-color-scheme`，版本更新紀錄維持精簡結果導向。
- **Domain Skin（Growpilot 專屬辨識度，與 Tripilot 區隔）**：
  - **品牌標誌與 PWA 圖示**：採用滿版實心深月光藍底（`#0F284E`，零透明通道，杜絕 iOS 桌面黑底）搭配幾何 `G-Ring` 標誌（`#F8FAFC` 配置圓環 + `#60A5FA` 鋼藍切角橫槓與軌道原點），並於 `favicon.svg` 支援瀏覽器深淺分頁自適應反白。
  - **冷霧灰底色**：Light 模式採 `#F3F6FA`（冷霧灰），讓 `#FFFFFF` 卡片邊界更清晰並維持理性的金融帳本氣質；桌面頂部導覽列（`52px` 精簡高度）與淨值 Hero 主卡採深月光藍（`#0F284E`）建立視覺錨點，關鍵行動 CTA 採鋼藍（`#1D5FA7`）點亮品牌識別；行動裝置底部導覽列則回歸亮色表面（`--color-surface`）搭配內嵌鋼藍按鈕，避免上下深色夾擊與漂浮 FAB 遮擋。
  - **純無襯線字體系統**：全站採用無襯線體（不引入襯線 Display 字體），僅於股票代號、幣別代碼、日期、版號與 API Token 等識別符使用等寬字體（`--font-mono`）。

---

## 2. Color Palette & Theme Scopes（方案 A：克制鋼藍）

所有顏色一律以 CSS Custom Properties 定義於單一 `:root` 權杖表，特徵元件僅能消費語意權杖，嚴禁寫死 Hex、RGB 或任意透明色碼。所有文字與互動邊框／圖示須通過 WCAG 2.2 AA 對比門檻（一般文字 `>= 4.5:1`、大字 `>= 3.0:1`、非文字 UI 與焦點環 `>= 3.0:1`）。

### 2.1 Light Theme（預設 `:root`）

| 類別 | Token 名稱 | 色值 | 用途與對比說明 |
|---|---|---|---|
| **畫布與表面** | `--color-bg` | `#F3F6FA` | 主畫布冷霧灰底色（強化與白卡之邊界對比） |
| | `--color-surface` | `#FFFFFF` | 卡片、表單面板、對話框表面 |
| | `--color-surface-muted` | `#E8EEF5` | 凹陷區、表頭、次要膠囊底、Skeleton 底色 |
| **Hairline 邊框** | `--color-border-soft` | `rgba(15, 40, 78, 0.06)` | 列表內部分隔線 |
| | `--color-border` | `rgba(15, 40, 78, 0.11)` | 卡片與面板標準 `1px` Hairline 邊框 |
| | `--color-input-border` | `rgba(15, 40, 78, 0.18)` | 表單輸入框與可互動邊框 |
| | `--color-border-strong` | `rgba(15, 40, 78, 0.28)` | Hover / Active 邊框強化態 |
| **文字層級** | `--color-text-primary` | `#141C2B` | 主標題、金額、正文主墨色（在 `#FFFFFF` / `#F3F6FA` 上皆高於 `14:1`） |
| | `--color-text-secondary` | `#3F4D63` | 次要說明、副標題、座標軸標籤（在 `#FFFFFF` / `#F3F6FA` / `#E8EEF5` 上皆 `>= 7.3:1`） |
| | `--color-text-muted` | `#5D6C82` | 微註記、Placeholder、未啟用標籤（在 `#FFFFFF` / `#F3F6FA` / `#E8EEF5` 上皆 `>= 4.5:1`，與 `secondary` 維持 `1.60:1` 階層區隔） |
| **品牌與鋼藍強調** | `--color-primary` | `#0F284E` | 主品牌深月光藍、構造錨點、淨值主線 |
| | `--color-on-primary` | `#FFFFFF` | 深月光藍底上之文字與圖示 |
| | `--color-primary-hover` | `#183A6B` | 主品牌 hover 態 |
| | `--color-accent` | `#1D5FA7` | 關鍵主行動 CTA（`.btn-primary`／「新增資產」／登入送出）、焦點環、Active 框線 |
| | `--color-on-accent` | `#FFFFFF` | 鋼藍按鈕上之文字與圖示（`>= 6.4:1`） |
| | `--color-accent-hover` | `#174B87` | 鋼藍 CTA hover 態 |
| | `--color-accent-ink` | `#174B87` | 淺底／白底上的可點擊文字連結、Active 切換標籤文字（`>= 7.5:1`） |
| | `--color-accent-soft` | `#EDF4FC` | 選中態膠囊、時間切換 active 底色、提示條淡底 |
| | `--color-accent-border` | `rgba(29, 95, 167, 0.30)` | 鋼藍 active 切換膠囊之 `1px` 細邊框 |
| **Topbar 導覽錨點** | `--color-topbar-bg` | `#0F284E` | 桌面頂部導覽列（`52px`）深月光藍實底（行動底欄採 `--color-surface` 輕盈表面） |
| | `--color-topbar-text` | `#F8FAFC` | 頂部導覽列品牌文字與圖示 |
| | `--color-topbar-border` | `rgba(96, 165, 250, 0.28)` | 頂部導覽列底部 `1px` 微鋼藍邊線 |
| | `--color-topbar-accent` | `#60A5FA` | 導覽列品牌圖示、焦點環與未讀圓點 |
| | `--color-topbar-avatar-*` | `rgba(255, 255, 255, 0.12)` / `rgba(147, 197, 253, 0.55)` | 深藍頂欄頭像鈕（`34×34px`）底色與邊框（行動底欄切換為 `.on-surface` 亮底高對比樣式） |
| **私人銀行 Hero 卡** | `--color-hero-bg` | `#0F284E` | `TotalWealthCard` 深月光藍 Hero 實底 |
| | `--color-hero-surface` | `rgba(255, 255, 255, 0.08)` | Hero 內部更新鈕、堆疊條底槽與骨架屏表面 |
| | `--color-hero-border` | `rgba(96, 165, 250, 0.24)` | Hero 外框與內部控制項細邊框 |
| | `--color-hero-text` / `-muted` | `rgba(248, 250, 252, 0.96)` / `#A7B8CF` | Hero 淨值主字與次要標籤（`>= 7.5:1`） |
| | `--color-hero-grid` / `-crosshair` | `rgba(248, 250, 252, 0.065)` / `rgba(96, 165, 250, 0.34)` | 固定 `72px` 右上漸隱精密格線＋交點準星（radial mask 避開左側淨值大字） |
| | `--color-hero-cat-*` | `#60A5FA` / `#94A3B8` / `#93C5FD` / `#D99B5E` | Hero 100% 資產構成條分類色（股票／現金／其他／負債，與漲跌解耦） |
| **語意警示（非漲跌）** | `--color-danger` | `#B91C1C` | 不可逆刪除按鈕／錯誤邊框 |
| | `--color-danger-ink` | `#991B1B` | 錯誤訊息與危險文字（`>= 7:1`） |
| | `--color-danger-soft` | `#FEF2F2` | 錯誤橫幅與危險確認提示淡底 |
| | `--color-warning` | `#B45309` | 匯率過期或需注意狀態標記 |
| | `--color-warning-ink` | `#92400E` | 過期／警告膠囊文字（`>= 6.5:1`） |
| | `--color-warning-soft` | `#FEF7EC` | 警告提示淡底 |

### 2.2 Dark Theme（預留 Sibling Tokens：`:root[data-theme="dark"]`）

Dark Mode 採同源語意系統設計（禁止 `filter: invert()` 或純 `#000000` / `#FFFFFF` 極端對比），透過明度階層區分卡片層次，並將強調色適度提亮與降飽和以避免眩光（halation）。

| 類別 | Token 名稱 | 色值 | 說明 |
|---|---|---|---|
| **Native Chrome** | `color-scheme` | `dark` | 同步原生捲軸、日期選擇器與 `<select>` 下拉選單 |
| **畫布與表面** | `--color-bg` | `#10151D` | 深霧藍黑畫布 |
| | `--color-surface` | `#171E29` | 卡片與容器表面（明度上抬） |
| | `--color-surface-muted` | `#1F2836` | 次級結構、Modal 內嵌區與膠囊底 |
| **Hairline 邊框** | `--color-border-soft` | `rgba(226, 232, 240, 0.07)` | 內部分隔線 |
| | `--color-border` | `rgba(226, 232, 240, 0.12)` | 容器邊緣線（比表面更亮以維持輪廓） |
| | `--color-input-border` | `rgba(226, 232, 240, 0.20)` | 輸入框邊框 |
| | `--color-border-strong` | `rgba(226, 232, 240, 0.30)` | Hover / Focus 邊框 |
| **文字層級** | `--color-text-primary` | `rgba(241, 245, 249, 0.90)` | 柔和柔白（不使用 `#FFFFFF`） |
| | `--color-text-secondary` | `#9BA8BC` | 次要說明與座標軸 |
| | `--color-text-muted` | `#8494AB` | 輔助註記（在 `#171E29` 上 `>= 4.5:1`） |
| **品牌與鋼藍強調** | `--color-primary` | `#7EB6F8` | 深色模式主品牌色與高亮控制 |
| | `--color-on-primary` | `#0B1320` | 主色上之深色文字（對比度 `>= 8.5:1`） |
| | `--color-primary-hover` | `#9BC7FA` | 主品牌 hover 態 |
| | `--color-accent` | `#529AE6` | 深色主按鈕（`.btn-primary`）、焦點環與 Active 標記 |
| | `--color-on-accent` | `#0B1320` | 鋼藍主按鈕深色文字（`>= 6.0:1`） |
| | `--color-accent-hover` | `#6FB0F0` | 鋼藍主按鈕 hover 態 |
| | `--color-accent-ink` | `#8DC1FA` | 深底／柔藍底文字（`>= 4.5:1`） |
| | `--color-accent-soft` | `rgba(82, 154, 230, 0.16)` | 選中膠囊與徽章淡底 |
| | `--color-accent-border` | `rgba(82, 154, 230, 0.40)` | Active 切換膠囊邊框 |
| **Topbar & Hero 錨點** | `--color-topbar-bg` / `-border` | `#0C1829` / `rgba(96, 165, 250, 0.24)` | 深色模式頂欄與行動底欄 |
| | `--color-hero-bg` / `-border` | `#12243D` / `rgba(96, 165, 250, 0.28)` | 深色模式淨值 Hero 卡背景與邊框 |
| **語意警示（非漲跌）** | `--color-danger` / `-ink` / `-soft` | `#F87171` / `#FCA5A5` / `rgba(248, 113, 113, 0.16)` | 錯誤與不可逆警示 |
| | `--color-warning` / `-ink` / `-soft` | `#FBBF24` / `#FDE68A` / `rgba(251, 191, 36, 0.16)` | 過期／提醒標記 |

> **3-Way 主題切換與兩層 CSP-Safe Zero-FOUC 機制（Suite Spine）**：採用兩層無閃爍啟動架構（零 inline `<script>`，嚴守 CSP）：（1）`index.html` 的 `<head>` 於 `<meta name="theme-color">` 後同步載入同源 `<script src="theme-init.js"></script>`（無 `defer`/`async`），於首次繪製前讀取 `localStorage`（`growpilot.theme` 與舊鍵 `app_settings`）或 `prefers-color-scheme`，即時套用 `data-theme` 並更新 `<meta name="theme-color">`（Light `#0F284E` / Dark `#0C1829`）；（2）Angular 啟動時於 `provideAppInitializer` 透過 `ThemeService` 接手，預設為 `system`（可在 `UserMenuComponent` 帳號選單透過 `role="group"`、`aria-pressed` 三段式快速切換且不強制關閉選單以便即時預覽，亦可在 `SettingsModalComponent` 雙向同步切換 `light | dark | system`），持續監聽 `prefers-color-scheme` 並於切換瞬間於 `<html>` 短暫套用 `theme-switching` 類別抑制過渡閃爍。

### 2.2b Asset Category Dot Tokens（純 CSS Light/Dark 成對語意權杖）

資產卡片徽章圓點（`--color-asset-*`）完全由 `_tokens.scss` 定義雙主題成對色值（禁止以 JS 注入單一亮色 `--theme-*-rgb`），確保在 `--color-surface-muted`（Light `#E8EEF5` / Dark `#1F2836`）上皆維持 `>= 4.5:1` 對比度：
- `--color-asset-stock`：`#0F284E`（Light）／ `#60A5FA`（Dark）
- `--color-asset-cash` / `--color-asset-pending`：`#526075`（Light）／ `#94A3B8`（Dark）
- `--color-asset-crypto`：`#6B588F`（Light）／ `#B2A1D1`（Dark）
- `--color-asset-gold`：`#85682D`（Light）／ `#E5BA5C`（Dark）
- `--color-asset-liability`：`#9A5B25`（Light）／ `#D99B5E`（Dark）
- `--color-asset-credit-card`：`#8F5A24`（Light）／ `#E2B07E`（Dark）

### 2.3 Market Polarity Scopes（台／美股漲跌慣例切換）

漲跌語意嚴格限定於「未實現損益、報酬率、淨值變動與結清盈虧方向」，不得用於一般按鈕、交易操作類型或資產分類。

- **基礎紅綠原語**：
  - Light：`--color-market-red: #C83E3B`（`-ink: #A62F2C`、`-soft: #FDF2F2`）；`--color-market-green: #157A5B`（`-ink: #106349`、`-soft: #EEF8F4`）
  - Dark：`--color-market-red: #F87171`（`-ink: #FCA5A5`、`-soft: rgba(248, 113, 113, 0.16)`）；`--color-market-green: #34D399`（`-ink: #6EE7B7`、`-soft: rgba(52, 211, 153, 0.16)`）
- **Root Polarity Scope**：
  - `:root`, `:root[data-market="tw"]`（預設台股紅漲綠跌）：`--color-positive` 對應 `--color-market-red*`；`--color-negative` 對應 `--color-market-green*`；深藍 Hero 卡同步切換 `--color-hero-positive-*`（`#FCA5A5` 柔底）與 `--color-hero-negative-*`（`#6EE7B7` 柔底）確保深底對比 `>= 4.5:1`。
  - `:root[data-market="us"]`（美股綠漲紅跌）：`--color-positive` 對應 `--color-market-green*`；`--color-negative` 對應 `--color-market-red*`；Hero 同步反轉 `--color-hero-positive-*` 與 `--color-hero-negative-*`。
- **色彩獨立性（Color Independence）**：所有損益數值必須**同時**呈現方向箭頭（`▲` / `▼`）與明確正負號（`+` / `-`），確保色覺辨識差異者與灰階檢視下仍可 100% 判讀。

### 2.4 Chart Categorical Palette（與漲跌紅綠徹底解耦）

資產配置圓餅圖與歷史趨勢圖嚴禁借用漲跌紅／綠作為分類色（例如現金禁用綠、負債禁用紅），改採以下跨主題語意權杖：

| 分類 | Light 色值 | Dark 色值 | Token 名稱 | 說明 |
|---|---|---|---|---|
| **總資產淨值（主線）** | `#0F284E` | `#E2EBF6` | `--color-chart-net-worth` | 趨勢圖主折線（實線 `width: 2.5`） |
| **股票（一／二／三階）** | `#0F284E` / `#1D5FA7` / `#4B7FB8` | `#93C5FD` / `#60A5FA` / `#3B82F6` | `--color-chart-stock-1` ~ `3` | 資產配置與台／美股圓餅切片依序取用 |
| **現金** | `#64748B` | `#94A3B8` | `--color-chart-cash` | 中性灰藍（**禁用綠色**） |
| **負債** | `#9A5B25` | `#D99B5E` | `--color-chart-liability` | 暖棕（**禁用紅色**） |
| **信用卡** | `#B57C47` | `#E2B07E` | `--color-chart-credit-card` | 同系列暖棕淺階，折線圖須配虛線區分 |
| **其他（加密貨幣／黃金／待結清）** | `#7C6A9E` | `#B2A1D1` | `--color-chart-other` | 灰紫輔助色；多系列並存時須輔以點線／標記形狀區分 |

### 2.5 Role Badges（移除靛紫漸層）

使用者選單與管理頁角色標籤改用克制鋼藍與中性層級：
- `OWNER`：暖琥珀霧底（Light `#FEF7EC` / `#92400E`；Dark `rgba(251, 191, 36, 0.16)` / `#FDE68A`）
- `ADMIN`：鋼藍霧底（`var(--color-accent-soft)` / `var(--color-accent-ink)`）
- `FRIEND`：冷灰藍霧底（Light `#E8EFF8` / `#1E3A6B`；Dark `rgba(148, 163, 184, 0.18)` / `#CBD5E1`）
- `PAID`：深鋼藍實底（`var(--color-primary)` / `var(--color-on-primary)`，**禁止紫色漸層**）
- `USER`：中性霧底（`var(--color-surface-muted)` / `var(--color-text-secondary)`）

---

## 3. Typography, Spacing, Radii, Surface & Motion Strategy

### 3.1 Typography
- **Font Families**：
  - `--font-sans: 'Inter', 'PingFang TC', 'Microsoft JhengHei', 'Noto Sans CJK TC', system-ui, -apple-system, sans-serif;`（純無襯線，不加入任何襯線 Display 字體）
  - `--font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;`（限股票代號、幣別代碼、日期、版本號與 API Token）
- **Type Scale（Operate 緊湊比例 `1.125–1.200`）**：
  - `--fs-hero-kpi: 2.35rem`（Hero 主淨值數字，行動端 `1.85rem`，`line-height: 1.12`、`letter-spacing: -0.02em`）
  - `--fs-kpi: 2rem`（`32px`，行動端 `1.625rem` / `26px`，`line-height: 1.15`、`letter-spacing: -0.02em`）
  - `--fs-h1: 1.25rem`（`20px`，`line-height: 1.3`）
  - `--fs-h2: 1.0625rem`（`17px`，`line-height: 1.35`）
  - `--fs-body: 0.9375rem`（`15px`，`line-height: 1.5`；行動裝置 `<input>`/`<select>` 字級維持 `>= 16px` 以防止 iOS Safari 自動放大）
  - `--fs-sm: 0.8125rem`（`13px`，`line-height: 1.45`）
  - `--fs-xs: 0.75rem`（`12px`，`line-height: 1.4`）
  - 圖表座標軸與微註記下限：`11px`（`0.6875rem`，禁止 `10px`）
- **Weight Discipline**：僅使用 `400`（正文）、`500`（標籤／次要控制項）、`600`（標題／強調數據／主要按鈕／選中標籤）。**禁止使用 `700`/`800`/`bold`，亦禁止在 hover / active / selected 狀態間切換字重造成文字跳動**。
- **Mixed-Script & Optical Precision**：
  - 所有數字欄位、價格、漲跌幅、匯率、數量、日期與圖表數值強制加上 `font-variant-numeric: tabular-nums`。
  - 圖示搭配文字的按鈕統一採用 `display: inline-flex; align-items: center; line-height: 1.2;`，修正中英混排基線偏移。
  - 標題套用 `text-wrap: balance;`；進行中或截斷文案使用真實刪節號 `…`（例如「載入中…」「儲存中…」）。

### 3.2 Spacing & Radii Grammar
- **Spacing（`4px` 基底）**：`--space-1: 4px`、`--space-2: 8px`、`--space-3: 12px`、`--space-4: 16px`、`--space-5: 24px`、`--space-6: 32px`；一般控制項標準高度 `--control-height: 40px`（桌面預設；`@media (pointer: coarse)` 觸控環境自動調整為 `44px`），頂部與行動導覽列高度 `--topbar-height: 52px`（搭配桌機 `32px` Topbar CTA、`34×34px` 頭像與行動端內嵌 `34px` CTA，零漂浮 FAB）；行動端卡片與頁面內距收緊至 `12px–16px` 搭配 `--radius-md`（`12px`）。
- **Radii（家族 5 階圓角系統）**：
  - `--radius-xs: 5px`（徽章、資產 Logo 縮圖、小標籤）
  - `--radius-sm: 7px`（按鈕、輸入框、選擇器、篩選膠囊）
  - `--radius-md: 12px`（資產卡片、小工具卡片、清單容器）
  - `--radius-lg: 16px`（Modal 對話框、主要區塊面板、Bottom Sheet）
  - `--radius-pill: 9999px`（圓形頭像、純圓形圖示按鈕）
- **Elevation**：
  - `--shadow-card: 0 1px 2px rgba(15, 40, 78, 0.04);`（Light 靜止輔助，主輪廓仍由 `1px solid var(--color-border)` 承擔；Dark 設為 `none` 改以明度差區隔）
  - `--shadow-float: 0 10px 28px rgba(15, 40, 78, 0.12);`（浮動 Menu / Popover / Dialog；Dark 為 `0 12px 32px rgba(0, 0, 0, 0.45)`）

### 3.3 Motion Discipline
- **Compositor-Only**：僅允許動畫 `transform` 與 `opacity`；**全面禁止 `transition: all`**，須明確列舉屬性（如 `transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1), opacity 180ms ease-out;`）。
- **Duration Budget**：按鈕／開關微回饋 `100–150ms`；下拉／Popover／Tab 切換 `150–250ms`；Dialog / Sheet `250–350ms`；一律採 `cubic-bezier(0.23, 1, 0.32, 1)`，禁用彈性／回彈效果。
- **Popover Origin**：下拉與彈出層從 `scale(0.95)` 搭配觸發源 `transform-origin` 展開，禁止 `scale(0)`。
- **Device & Reduced-Motion Guards**：
  - 卡片懸停位移（如 `translateY(-2px)`）必須包覆於 `@media (hover: hover)`，避免觸控裝置點擊後殘留懸停態。
  - 全域包含 `@media (prefers-reduced-motion: reduce)`，關閉非必要位移／縮放並維持內容可見（`opacity: 1`）；數字滾動動畫亦須於 reduced-motion 下直接呈現目標值。

---

## 4. Component & Accessibility Stack

### 4.1 Non-Material `@angular/cdk` Stack（Zoneless + Signals）
本專案採 `provideZonelessChangeDetection()` 與 100% `ChangeDetectionStrategy.OnPush`，不引入 `@angular/material`，並使用與 `@angular/core ^22.3.0` 對應版本的 `@angular/cdk` 承擔所有複雜互動無障礙語意：

1. **`@angular/cdk/dialog` + `@angular/cdk/a11y`**：
   - `ModalService`、`ModalContainerComponent` 與 `ConfirmDialogService` 全面建構於 `@angular/cdk/dialog`（配合 `Overlay.scrollStrategies.block()`），提供標準 `role="dialog"` / `role="alertdialog"`、`aria-modal="true"`、`aria-labelledby`、`cdkTrapFocus` / `autoFocus: 'first-tabbable'`、`Escape`（含 CJK IME 保護）與背景點擊關閉保護（close guard），以及**關閉後自動將焦點歸還給原本觸發按鈕**。
   - 所有對話框遵守行動視口安全：`max-height: 90dvh`、`overscroll-behavior: contain`、`padding-bottom: env(safe-area-inset-bottom, 0px)`。
2. **`@angular/cdk/menu`（或 `FocusKeyManager`）**：
   - 應用於 `user-menu`、Widget 顯示設定面板與下拉選單，支援方向鍵、`Home` / `End` 與 `Escape` 鍵盤導覽。
3. **`@angular/cdk/overlay`**：
   - 應用於 `info-tooltip` 與浮動選單，直接透過 CDK Overlay Portal 掛載於頂層，徹底解決 `overflow: hidden` 裁切問題，並消除 `::ng-deep` 與 `!important` 定位補丁。

### 4.2 Shared Primitives Layer（薄型共用元件樣式層）
所有全站 Token 與共用原語皆收斂於 `src/styles/_tokens.scss` 與 `src/styles/_primitives.scss`（已移除舊版 `assets/styles/_theme.scss` 別名層與 `asset.config.ts`）：
- 統一按鈕與控制項契約：`.btn-primary`、`.btn-ghost`、`.btn-danger`、`.icon-btn`、`.field`、`.badge`、`.empty-state`、`.error-banner`。
- 統一焦點環：所有互動控制項於 `:focus-visible` 顯示 `outline: 2px solid var(--color-accent); outline-offset: 2px;`，不得移除或以低對比陰影取代。
- 互動元素語意：所有可點擊卡片（如「新增資產」卡片與資產卡本身）必須使用原生 `<button type="button">` 或 `<a>`，禁止使用 `<div role="button">` 或 bare `(click)`。

### 4.3 Layout & WCAG 2.2 AA Floor
- `index.html` 將 `<html lang="en">` 修正為 `lang="zh-Hant-TW"`（對應繁體中文介面）。
- `html, body` 設定 `overflow-x: clip`（避免 `overflow: hidden` 破壞 `position: sticky`）與 `scroll-padding-top`（確保鍵盤跳轉焦點不會被頂部 sticky header 遮擋）。
- Flex 子項目加上 `min-width: 0`，CSS Grid 軌道使用 `minmax(0, 1fr)`，長代號／URL／PAT Token 加上 `overflow-wrap: anywhere`，確保 `320px` 窄螢幕與 `200%` 瀏覽器縮放零水平捲軸。
- `<img>` 一律補齊明確 `width` 與 `height` 属性避免版面偏移（CLS）。
- 互動觸控目標最小 `24×24px`（行動主要 CTA 與圖示按鈕 `>= 44×44px`），並設定 `touch-action: manipulation`。

---

## 5. Domain-Specific Semantics, Data Visualization & Micro-UX

### 5.1 資產分類中文化與中性動作語意
- **單一翻譯映射表**：前端任何顯示層（卡片徽章、詳情頁標籤、圓餅圖圖例、趨勢圖系列名稱）禁止直接渲染未翻譯的全大寫枚舉，一律經共用顯示映射轉換：
  - `STOCK` → `股票`
  - `CASH` → `現金`
  - `CRYPTO` → `加密貨幣`
  - `GOLD` → `黃金`
  - `LIABILITY` → `負債`
  - `CREDIT_CARD` → `信用卡`
  - `PENDING` → `待結清`
- **中性交易類型解耦**：交易明細中的動作標籤（`買入`、`賣出`、`存入`、`提領`、`轉帳`、`調整`）代表操作性質而非投資損益，一律採中性灰藍或鋼藍輔助膠囊呈現，**禁止套用台／美股紅綠漲跌色**。僅實際數量／金額之正負變動或損益數值依市場慣例顯示極性色並搭配 `+` / `-`。
- **文案語言一致性**：全站 UI 統一為繁體中文（包含 `ReleaseNotesModalComponent` 與 `UpdateToastComponent`，不留孤立語系切換鈕；專有名詞如 `Growpilot`、`Remote MCP`、`API Token` 依慣例保留）。

### 5.2 幣別精度與真實資料新鮮度（Truthful Data & Freshness）
- **幣別格式化**：所有金額一律使用 `Intl.NumberFormat` 搭配實際幣別代碼（如 `TWD`、`USD`、`JPY`），並依幣別與數值類型設定合理小數位（`TWD`/`JPY`/`KRW` 預設 0 位；外幣現值／單價 2 位；匯率與黃金／加密貨幣數量依單位精度），**全面禁止硬編寫死 `$`**。
- **真實新鮮度（Truthful Freshness）**：
  - `lastUpdated` 僅於資產列表、市場報價或匯率實際請求**成功回傳**後更新；移除初始化預設 `new Date()` 與 `setTimeout` 無條件寫入現在時間的假更新行為。
  - 若最近一次更新失敗，保留前一次成功時間戳（或顯示「尚未取得最新報價」），於頂部／總資產卡顯示可辨識的「資料可能過期」狀態標記並提供可點擊的「重試」按鈕。

### 5.3 全介面隱私遮罩一致性（Privacy Parity）
- **全介面隱私遮罩一致性（Privacy Parity）**：開啟 `privacyMode` 時，遮罩範圍必須涵蓋整個資料表面：
  1. 總資產淨值 Hero 卡的金額、未實現損益、總負債與待結清金額（**100% 堆疊資產構成條與百分比圖例僅呈現真實比例、不含任何金額，於隱私模式下可保留比例呈現**）。
  2. 個別資產卡片與資產詳情頁摘要／交易明細金額。
  3. ECharts **歷史趨勢圖**（隱藏 Y 軸金額刻度與 Tooltip 金額數值，保留時間軸與趨勢輪廓或顯示明確「隱私模式已啟用」提示）。
  4. ECharts **資產配置圓餅圖**（Tooltip 與表格備援隱藏具體金額，僅顯示分類名稱與佔比百分比）。

### 5.4 ECharts 圖表與無障礙規範
- **Runtime Token Bridge**：建立共用 helper（如 `readChartTokens()`），於圖表計算時透過 `getComputedStyle(document.documentElement)` 讀取 `--color-chart-*`、`--color-text-secondary`、`--color-border`、`--color-surface`、`--color-positive`、`--color-negative`，並於 `data-theme` 或 `data-market` 變更時響應重算。
- **防呆與可讀性**：
  - 多系列趨勢圖限制同時顯示 `<= 6` 條線；不單靠顏色區分線條，依系列搭配實線（`solid`）／虛線（`dashed`）／點線（`dotted`）與圖例切換鈕（`<button type="button" [attr.aria-pressed]="...">`）。
  - 座標軸與圖例文字一律 `>= 11px` 且對比度 `>= 4.5:1`，Tooltip／軸標籤套用 `tabular-nums`。
  - 圓餅圖（Donut）與趨勢圖均須提供鍵盤可存取的**精簡資料摘要表格**，達成顏色獨立與螢幕閱讀器無障礙；其中概況總覽 `WidgetCardComponent` 於 `.card-header` 右側暴露 `[cardActions]` 插槽，於圖表非 `loading` 且有資料時掛載「明細 / 隱藏明細」（`aria-expanded`）切換鈕，預設維持 `.sr-only` 以節省圓餅圖下方高度，展開時才於圖表下方顯示完整明細表。
  - 維持單一重型渲染器掛載，避免桌面與行動版同時掛載重複的 ECharts Canvas 實例。
  - 超過 50 筆的交易紀錄清單套用 `content-visibility: auto`（或虛擬捲動）維持捲動效能。

### 5.5 表單、CJK IME 與非快樂狀態規範
- **CJK IME 防護**：所有支援 `Enter` 送出的輸入框（包含資產詳情頁更名欄與表單）必須檢查 `event.isComposing || event.keyCode === 229`，避免中文選字確認時誤送出。
- **驗證與貼上規則**：
  - 不預先停用（pre-disable）表單主送出按鈕，改於點擊送出時執行驗證、以 `role="alert"` 呈現錯誤摘要並將焦點移至第一個無效欄位；僅於 HTTP 請求進行中鎖定按鈕防止重複送出。
  - 驗證時機為非空 blur 或 submit；欄位修正為有效值後立即清除錯誤訊息與 `aria-invalid`。
  - 不阻擋貼上，並在驗證前正規化前後空白與千分位逗號。
  - 具未儲存編輯內容的表單對話框提供關閉前確認保護。
- **取代所有原生彈窗**：
  - **不可逆刪除／危險操作**（刪除資產、刪除交易、變更用戶權限、刪除用戶、撤銷 PAT）：改採 `@angular/cdk/dialog` 實作具名應用內確認對話框（明確列出對象名稱與後果，如「確定要刪除資產「台積電」嗎？」並提供「取消」與「確認刪除」）。
  - **常規提醒與錯誤回饋**（免費版 5 筆上限引導、進階資產鎖定引導、結清失敗、即將推出提示）：改採應用內確認對話框或持久化錯誤橫幅／Toast，**全站零 `confirm()` / `alert()`**。
- **全站五態到位**：
  1. **Loading**：與實際卡片／圖表／列表輪廓對齊的 Skeleton 占位，取代純空白或會造成版面跳動的 Spinner。
  2. **Empty**：3–8 字明確標題＋簡短目的說明＋一個主要行動 CTA（如「尚未建立資產」＋「新增第一筆資產」）。
  3. **Error**：白話說明失敗原因、保留使用者輸入內容、提供即時「重試」按鈕。
  4. **Destructive Confirmation**：具名對話框雙重把關。
  5. **Mobile / Heavy View**：`320px` 單欄安全排布與行動對話框安全區適配。

---

## 6. Project Non-Goals（本專案明確禁令清單）

以下設計與實作反模式於本專案一律禁止，Code Review 與 Pre-Ship Audit 發現任何一項即判定不通過：

1. **禁止假 Sparkline 與無遮罩通用全版格線 SVG**：嚴禁任何無真實資料支撐的裝飾性 `<svg>` 折線、背景波浪，或未經漸隱遮罩直接壓過核心數字的通用 AI 滿版格線（`total-wealth-card` 僅允許右上角固定 `72px` radial-masked 格線與交點準星）。
2. **禁止靛紫漸層與靛紫色系**：全面移除 `#4f46e5`、`#6366f1`、`#8b5cf6`、`#4338ca` 及卡片／角色膠囊之 `linear-gradient(...)`。
3. **禁止毛玻璃 `backdrop-filter: blur(...)`**：導覽列、Modal 遮罩與小工具標題列皆改採實心／高不透明度表面搭配 Hairline 邊框。
4. **禁止 `24px` 統一大圓角**：廢除 `$radius: 24px` 與 `20px` 圓角寫死，嚴格收斂至 `5 / 7 / 12 / 16 / 9999px` 家族階梯。
5. **禁止未翻譯全大寫枚舉標籤**：UI 徽章、篩選器與圖表圖例禁止直接輸出 `STOCK`、`CREDIT_CARD`、`LIABILITY` 等原始枚舉鍵值。
6. **禁止原生 `confirm()` / `alert()`**：零瀏覽器原生對話框，全部改用 `@angular/cdk/dialog` 或應用內通知橫幅。
7. **禁止假匯率／假資料更新時間**：禁止未確認請求成功即以 `new Date()` 或 `setTimeout` 假造新鮮度時間戳。
8. **禁止硬編寫死 `$`**：所有金額顯示與圖表 Tooltip 一律透過 `Intl.NumberFormat` 依幣別代碼格式化。
9. **禁止 `transition: all`**：全部改為明確列舉 `transform`、`opacity` 或特定互動屬性。
10. **禁止 `::ng-deep` 與 `!important`**：透過 `@angular/cdk/overlay` 與乾淨的 CSS Token／層級結構徹底消滅樣式覆寫駭客。
11. **禁止其他 AI-Slop 反模式**：禁止使用 Emoji 當 UI 圖示（如 `📈`）、禁止 `4px` 厚彩色左邊框條、禁止字重 `>= 700`、禁止將 `<div (click)>` 充當按鈕、禁止停用按鈕上掛 Tooltip。
12. **禁止 JS 注入單一主題 RGB 權杖**：嚴禁透過 `style.setProperty('--theme-...-rgb', ...)` 覆寫或繞過 CSS `:root[data-theme="dark"]` 成對語意權杖。

