# Finance Dashboard 部署與 Tag 自動發版指南

本專案已對齊 Tripilot（旅遊平台）的雲端架構與 CI/CD 流程：

- **前端（`frontend/`）**：Firebase Hosting（專案 `finance-dashboard-487816`），已透過 `firebase.json` 將 `/api/**`、`/mcp`、`/llms.txt` 轉發到 Cloud Run。
- **後端（`backend/`）**：Google Cloud Run 服務 `finance-backend`（區域 `asia-east1`，使用 `backend/Dockerfile` 預設 `prod` image，**啟動時會自動執行 `alembic upgrade head`** 完成資料庫欄位更新）。
- **資料庫**：PostgreSQL（例如 Supabase）。

只要完成以下「**一次性的環境變數與 GitHub Secret 設定**」，未來每次推上版本標籤（例如 `git tag v2.0.1 && git push origin v2.0.1`），就會同時自動觸發：
1. **GitHub Release**：從 `releases.json` 擷取中英文更新日誌建立發版頁面（[`.github/workflows/release.yml`](../.github/workflows/release.yml)）
2. **後端自動部署**：跑完 lint / type-check / pytest 後部署 `backend/` 到 Cloud Run `finance-backend`（[`.github/workflows/deploy-api.yml`](../.github/workflows/deploy-api.yml)）
3. **前端自動部署**：跑完驗證並編譯 Angular PWA 後部署到 Firebase Hosting（[`.github/workflows/deploy-web.yml`](../.github/workflows/deploy-web.yml)）

---

## 觀念說明：環境變數 vs. GitHub Secrets 差在哪？

| 類型 | 存放位置 | 用途 | 你需要設哪些 |
|---|---|---|---|
| **環境變數（Env Vars）** | Google Cloud Run 控制台（後端容器執行時讀取） | 告訴後端連哪個資料庫、誰是系統擁有者、允許哪些網域連線 | `APP_ENV`、`DATABASE_URL`、`CORS_ORIGINS`、`CRON_SECRET`、`OWNER_EMAILS`（選填 `ADMIN_EMAILS`、`LOGO_DEV_TOKEN`） |
| **GitHub Secret** | GitHub Repo 的 Settings 裡（GitHub Actions 機器人執行時讀取） | 讓 GitHub Actions 有權限代表你部署到 Firebase Hosting 與 Cloud Run | `FIREBASE_SERVICE_ACCOUNT`（或另設 `GCP_SA_KEY`） |

> `backend/Dockerfile` 在容器啟動時會自動執行 `alembic upgrade head`，且 `deploy-api.yml` 使用 `env_vars_update_strategy: merge`，因此 Cloud Run 設定過的環境變數在每次自動部署後都會保留，**不需在 GitHub Secrets 重複放資料庫密碼**。

---

## 步驟 1：設定 Cloud Run 後端環境變數（一次性）

前往 **Google Cloud Console -> Cloud Run -> `finance-backend`（`asia-east1`）-> Edit & deploy new revision -> Variables & Secrets**：

| 變數名稱 | 建議設定值 | 說明 |
|---|---|---|
| `APP_ENV` | `PROD` | 啟用正式模式（關閉 Swagger、啟用限流與安全標頭）。 |
| `DATABASE_URL` | `postgresql://...` | 正式 PostgreSQL 連線字串；建議存入 **Google Secret Manager** 掛載。 |
| `CORS_ORIGINS` | `https://finance-dashboard-487816.web.app,https://finance-dashboard-487816.firebaseapp.com` | 允許呼叫 API 的前端網址（多筆以半形逗號分隔，禁止 `*`）。 |
| `CRON_SECRET` | 32 位以上隨機字串 | 供 Cloud Scheduler 呼叫 `POST /api/snapshots/capture-all` 時帶入 `X-Cron-Secret` 標頭。可用 `openssl rand -hex 32` 產生。 |
| `OWNER_EMAILS` | 你的 Gmail（例如 `example@gmail.com`） | 自動取得系統 `OWNER` 權限。 |
| `ADMIN_EMAILS` | *(選填)* | 其他管理員信箱（多筆逗號分隔）。 |
| `LOGO_DEV_TOKEN` | *(選填)* | 股票公司 Logo 顯示用 Publishable Token。 |

> 提醒：`finance-backend` 與 Firebase 同屬 `finance-dashboard-487816` 專案時，Firebase Admin 會自動透過 Cloud Run 預設憑證（ADC）驗證 Google 登入，不需額外放憑證檔。

---

## 步驟 2：設定 GitHub Secrets 以啟用 Tag 自動部署（一次性）

1. 在 Google Cloud Console 進入 **IAM & Admin -> Service Accounts**：
   - 使用現有部署用 Service Account，或建立一個專供 GitHub Actions 使用的帳號，並賦予：
     - **Cloud Run Admin**（`roles/run.admin`）
     - **Cloud Build Editor**（`roles/cloudbuild.builds.editor`）或 **Artifact Registry Writer** + **Storage Admin**
     - **Service Account User**（`roles/iam.serviceAccountUser`）
     - **Firebase Hosting Admin**（`roles/firebasehosting.admin`）
   - 在該 Service Account 的 **Keys -> Add Key -> Create new key -> JSON** 下載金鑰內容。
2. 到 GitHub Repository 頁面，依序點擊 **Settings -> Secrets and variables -> Actions -> New repository secret**：
   - Name 填入 `FIREBASE_SERVICE_ACCOUNT`
   - Secret 貼上剛剛下載的整份 JSON 內容並儲存。
   - （`deploy-web.yml` 與 `deploy-api.yml` 皆支援直接使用 `FIREBASE_SERVICE_ACCOUNT`；若你想拆開前後端權限，也可另外建立 `GCP_SA_KEY`，`deploy-api.yml` 會優先讀取它。）

---

## 步驟 3：日常發版流程（打 Tag 即自動上下線）

版本號與更新日誌以根目錄 [`releases.json`](../releases.json) 為單一真相來源（可搭配 `.agents/skills/finance-dashboard-release/SKILL.md` 清單操作）：

```bash
# 1. 更新 releases.json 與各檔案版本號後，執行同步與檢查
node scripts/sync-releases.mjs
node scripts/sync-releases.mjs --check

# 2. 提交並推上 main 後，打上版本標籤並推送
git tag v2.0.0
git push origin v2.0.0
```

推送 `v*` 標籤後，可至 GitHub **Actions** 分頁查看三個自動部署與發版工作流程同時執行。

---

## 附錄：在自己電腦本機啟動測試（不影響正式環境）

若想在自己電腦瀏覽器完整測試（包含 Google 登入、Remote MCP、Release Notes 彈窗），可直接在**本機**拉下分支啟動：

```bash
git fetch origin
git checkout refactor/modernize-v2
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

> `frontend/proxy.conf.json` 已將本機 `/api`、`/mcp`、`/llms.txt` 自動轉發到 `http://127.0.0.1:8000`，開瀏覽器連 `http://localhost:4200` 即可完整互動測試，不會動到雲端正式資料庫。
