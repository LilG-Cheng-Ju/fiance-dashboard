# Finance Dashboard 部署與 Tag 自動發版指南

本專案已完全對齊 Tripilot（旅遊平台）的雲端架構與自動發版流程：

- **前端（`frontend/`）**：Firebase Hosting（專案 `finance-dashboard-487816`），已透過 `firebase.json` 將 `/api/**`、`/mcp`、`/llms.txt`、`/gpt-openapi.json`、`/.well-known/oauth-*` 與 `/oauth/{register,authorize,token,revoke}` 轉發到 Cloud Run（**保留 `/oauth/consent` 由 Angular SPA 處理**）。由 GitHub Actions [`deploy-web.yml`](../.github/workflows/deploy-web.yml) 自動建置部署。
- **後端（`backend/`）**：Google Cloud Run 服務 `finance-backend`（區域 `asia-east1`，使用 `backend/Dockerfile` 預設 `prod` image，**啟動時會自動執行 `alembic upgrade head`** 完成資料庫欄位更新）。由 **Cloud Run 內建的持續部署（Cloud Build 連結 GitHub）** 在推送 Tag 時自動建置部署。
- **資料庫**：PostgreSQL（例如 Supabase）。

只要完成以下一次性的設定，未來每次推上版本標籤（例如 `git tag v2.0.0 && git push origin v2.0.0`），就會同時自動觸發：
1. **GitHub Release**：從 `releases.json` 擷取中英文更新日誌建立發版頁面（[`.github/workflows/release.yml`](../.github/workflows/release.yml)）
2. **後端自動部署**：Google Cloud Run 透過 Cloud Build 監聽 `^v.*` Tag，自動用 `/backend/Dockerfile` 打包並部署至 `finance-backend`
3. **前端自動部署**：GitHub Actions 跑完驗證並編譯 Angular PWA 後，自動部署到 Firebase Hosting（[`.github/workflows/deploy-web.yml`](../.github/workflows/deploy-web.yml)）

---

## 觀念說明：環境變數 vs. GitHub Secrets 差在哪？

| 類型 | 存放位置 | 用途 | 你需要設哪些 |
|---|---|---|---|
| **環境變數（Env Vars）** | Google Cloud Run 控制台（後端容器執行時讀取） | 告訴後端連哪個資料庫、OAuth 公開網域、前端同意頁網域、誰是系統擁有者、允許哪些網域連線 | `APP_ENV`、`DATABASE_URL`、`CORS_ORIGINS`、`PUBLIC_BASE_URL`、`FRONTEND_BASE_URL`、`TRUSTED_PROXY_HOPS`、`CRON_SECRET`、`OWNER_EMAILS`（選填 `ADMIN_EMAILS`、`LOGO_DEV_TOKEN`） |
| **GitHub Secret** | GitHub Repo 的 Settings 裡（GitHub Actions 機器人執行時讀取） | 讓 GitHub Actions 有權限部署新版前端到 Firebase Hosting | `FIREBASE_SERVICE_ACCOUNT`（**只需這一個**，後端由 Cloud Run 原生持續部署處理，不需在 GitHub 放 `GCP_SA_KEY`） |

> `backend/Dockerfile` 在容器啟動時會自動執行 `alembic upgrade head`，且 Cloud Run 透過持續部署重建修訂版本時會保留原有環境變數，**不需在 GitHub Secrets 重複放資料庫密碼**。

---

## 步驟 1：設定 Cloud Run 後端環境變數（一次性）

前往 **Google Cloud Console -> Cloud Run -> `finance-backend`（`asia-east1`）-> 編輯並部署新修訂版本 (Edit & deploy new revision) -> 變數與密鑰 (Variables & Secrets)**：

| 變數名稱 | 建議設定值 | 說明 |
|---|---|---|
| `APP_ENV` | `PROD` | 啟用正式模式（關閉 Swagger、啟用限流與安全標頭）。 |
| `DATABASE_URL` | `postgresql://...` | 正式 PostgreSQL 連線字串；建議存入 **Google Secret Manager** 掛載。 |
| `CORS_ORIGINS` | `https://finance-dashboard-487816.web.app,https://finance-dashboard-487816.firebaseapp.com` | 允許呼叫 API 的前端網址（多筆以半形逗號分隔，禁止 `*`）。 |
| `PUBLIC_BASE_URL` | `https://finance-dashboard-487816.web.app` | **正式環境 OAuth 2.1 必填**（必須為無路徑 `https://` origin）。用於 RFC 9728/8414 `issuer`/`resource` metadata、`WWW-Authenticate` 與 MCP `serverInfo.icons`；未設定時正式環境 OAuth 端點會 fail-closed 回傳 `503`。 |
| `FRONTEND_BASE_URL` | `https://finance-dashboard-487816.web.app` | 承載 `/oauth/consent` 授權同意頁的 Angular 前端網域（正式環境須為 `https://` origin；未設定時會退回 `CORS_ORIGINS` 第一個 `https://` origin）。 |
| `TRUSTED_PROXY_HOPS` | `2`（經 Firebase Hosting → Cloud Run）或 `1`（直連 Cloud Run） | 反向代理附加真實客戶端 IP 至 `X-Forwarded-For` 的可信層數（預設 `0` 使用直連 socket IP；`backend/Dockerfile` 已移除 `--forwarded-allow-ips='*'` 防止左端偽造）。供市場查詢、OAuth DCR 與 Token 限流使用。 |
| `CRON_SECRET` | 32 位以上隨機字串 | 供 Cloud Scheduler（`X-Cron-Secret` 標頭）呼叫 `POST /api/snapshots/capture-all` 使用。 |
| `OWNER_EMAILS` | *(選填，保底名單)* | 你的 Gmail；既有資料庫中的 `OWNER` 權限不會被洗掉。 |
| `ADMIN_EMAILS` | *(選填)* | 其他管理員信箱（多筆逗號分隔）。 |
| `LOGO_DEV_TOKEN` | *(選填)* | 股票公司 Logo 顯示用 Publishable Token。 |

> 提醒：`finance-backend` 與 Firebase 同屬 `finance-dashboard-487816` 專案時，Firebase Admin 會自動透過 Cloud Run 預設憑證（ADC）驗證 Google 登入，不需額外放憑證檔。

---

## Remote MCP OAuth 2.1 連線與管理指南

Growpilot 後端已整合 `fastapi-core@v0.3.0` 的完整 MCP OAuth 2.1 授權伺服器（支援 RFC 9728 / 8414 / 7591 DCR、強制 PKCE `S256` 與 Refresh Token 輪換 + 重用偵測）：

1. **AI 助理自動連線（DCR）**：在 Claude、ChatGPT、Gemini 或支援 OAuth 2.1 的 MCP 客戶端填入 `https://finance-dashboard-487816.web.app/mcp`。客戶端會自動讀取 `/.well-known/oauth-protected-resource/mcp` → `/.well-known/oauth-authorization-server`，完成動態註冊並導向 `/oauth/consent` 讓使用者勾選 5 項財務權限（`assets:read`、`assets:write`、`transactions:read`、`transactions:write`、`snapshots:read`）。
2. **管理已授權應用**：登入網頁版後前往 **設定 -> AI 助理與 API 存取 -> 已授權 AI 連線**，即可檢視或一鍵撤銷任何 OAuth 授權（`GET/DELETE /api/oauth/grants`）。
3. **管理員靜態 OAuth 用戶端**：具備 `ADMIN` / `OWNER` 權限的互動式使用者可透過 `GET/POST/DELETE /api/admin/oauth/clients` 預先建立或停用靜態 OAuth 用戶端。
4. **備援方案**：不支援 OAuth 2.1 的 CLI 或自動化腳本仍可使用 Personal API Token（`fd_pat_...`）。

---

## 步驟 2：開啟 Cloud Run「持續部署」追蹤 Tag（對齊 Tripilot，一次性）

這步就像你在 Tripilot 設定的一樣，直接在 Google Cloud 網頁點幾下即可，完全不需在 GitHub 手動設定 GCP 金鑰：

1. 進入 **Google Cloud Console -> Cloud Run -> `finance-backend`（`asia-east1`）**。
2. 點選上方或「來源 / 觸發條件」分頁的 **「設定持續部署 (Set up continuous deployment)」**：
   - **存放區 (Repository)**：連結 GitHub 倉庫 `LilG-Cheng-Ju/fiance-dashboard`
   - **分支 / 標記規則 (Trigger type)**：選擇 **推送新標記 (Push new tag)**，正規表示式填 `^v.*`
   - **建置類型 (Build type)**：選擇 **Dockerfile**
   - **來源位置 (Source location)**：填入 `/backend/Dockerfile`
3. 儲存後，Google Cloud Build 就會在每次推送 `v*` 標籤時自動建置並部署 `finance-backend`。

> 小提醒：`backend/Dockerfile` 的最後一個 stage 為 `prod`（non-root、透過 GitHub Release wheel 安裝 `fastapi-core@v0.3.0` 而無需在映像檔內安裝 `git`、會自動執行 `alembic upgrade head`、`HEALTHCHECK` 動態讀取 `$PORT` 預設 `8080` 並監聽 Cloud Run `$PORT`），因此 Cloud Build 預設就會打包正確的正式版映像檔，且 `.dockerignore` 會自動忽略 `.venv/` 與測試檔。

---

## 步驟 3：設定 GitHub Secret 讓前端自動部署到 Firebase（一次性）

因為前端是由 GitHub Actions 的 [`deploy-web.yml`](../.github/workflows/deploy-web.yml) 部署，只需把 Firebase Hosting 部署權限放進 GitHub Secret：

1. 在本機專案執行 Firebase 官方精靈，或使用既有 Firebase Hosting Admin Service Account 金鑰 JSON（與 Tripilot 使用 `FIREBASE_SERVICE_ACCOUNT` 的方式相同）：
   ```bash
   firebase init hosting:github
   ```
   或在 **Google Cloud Console -> IAM 與管理 -> 服務帳戶**，選取具備 **Firebase Hosting Admin**、**Cloud Run Viewer**（因為 `firebase.json` 含 `/api/**` 與 `/mcp` 轉發至 Cloud Run）與 **Service Usage Consumer** 權限的帳號下載 JSON 金鑰。
2. 到 GitHub Repo 頁面 -> **Settings -> Secrets and variables -> Actions -> New repository secret**：
   - **Name**：`FIREBASE_SERVICE_ACCOUNT`
   - **Secret**：貼上整份 JSON 金鑰內容並儲存。

---

## 步驟 4：日常發版流程（打 Tag 即自動上下線）

版本號與更新日誌以根目錄 [`releases.json`](../releases.json) 為單一真相來源（可搭配 `.agents/skills/finance-dashboard-release/SKILL.md` 清單操作）：

```bash
# 1. 更新 releases.json 與各檔案版本號後，執行同步與檢查
node scripts/sync-releases.mjs
node scripts/sync-releases.mjs --check

# 2. 提交並推上 main 後，打上版本標籤並推送
git tag v2.0.1
git push origin v2.0.1
```

推送 `v*` 標籤後，**Cloud Build** 會自動更新後端 Cloud Run，而 **GitHub Actions** 會同步跑 `Release` 與 `Deploy Web to Firebase Hosting`。

---

## 附錄：在自己電腦本機啟動測試（不影響正式環境）

若想在自己電腦瀏覽器完整測試（包含 Google 登入、Remote MCP、Release Notes 彈窗），可直接在**本機**拉下最新主分支啟動：

```bash
git fetch origin
git checkout main
git pull origin main
```

### 終端機 1（後端 FastAPI，預設 `http://127.0.0.1:8000`）

```bash
cd backend
cp .env.example .env
# 如需在 http://localhost:4200 使用真實 Firebase Google 登入：
# 請將 Firebase Service Account JSON 放到 backend/config/firebase-service-account.json
# 若只想快速離線免登入開發（搭配 Swagger），可使用預設 APP_ENV=DEV + DEV_USER_ID=local-dev
uv sync --extra dev
uv run alembic upgrade head
uv run uvicorn main:app --reload --port 8000
```

### 終端機 2（前端 Angular，開啟 `http://localhost:4200`）

```bash
cd frontend
npm ci --legacy-peer-deps
npm start
```

> `frontend/proxy.conf.json` 已將本機 `/api`、`/mcp`、`/llms.txt`、`/gpt-openapi.json`、`/.well-known` 及 `/oauth/{register,authorize,token,revoke}` 自動轉發到 `http://127.0.0.1:8000`（同時保留 `/oauth/consent` 由 Angular 渲染）。本機 `.env` 設為 `PUBLIC_BASE_URL=http://localhost:4200` 與 `FRONTEND_BASE_URL=http://localhost:4200` 即可完整互動測試 OAuth 2.1 與 Remote MCP，不會動到雲端正式資料庫。
