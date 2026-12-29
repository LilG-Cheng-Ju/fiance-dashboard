export type AiMcpPlatformId = 'gemini' | 'chatgpt' | 'claude' | 'cli';

export interface AiMcpPlatformGuide {
  readonly id: AiMcpPlatformId;
  readonly label: string;
  readonly icon: string;
  readonly intro?: string;
  readonly setupUrl: string | null;
  readonly linkLabel: string | null;
  readonly step1Prefix: string | null;
  readonly step1Suffix: string | null;
  readonly extraSteps: readonly string[];
}

/**
 * Extensible catalog of AI platforms supporting Growpilot Remote MCP (OAuth 2.1 + PAT fallback).
 */
export const AI_MCP_PLATFORMS: readonly AiMcpPlatformGuide[] = [
  {
    id: 'gemini',
    label: 'Gemini',
    icon: 'auto_awesome',
    setupUrl: 'https://gemini.google.com/customize/connectors',
    linkLabel: 'Gemini 連線工具設定',
    step1Prefix: '前往 ',
    step1Suffix: '，點選新增自訂 MCP 伺服器。',
    extraSteps: [
      '貼上上方 Remote MCP 端點網址，系統將透過 OAuth 2.1 自動完成註冊與探索。',
      '於瀏覽器開啟的 Growpilot 授權頁面登入並勾選欲開放的財務權限即可完成連線。',
    ],
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    icon: 'forum',
    setupUrl: 'https://chatgpt.com/plugins',
    linkLabel: 'ChatGPT 連線工具設定',
    step1Prefix: '前往 ',
    step1Suffix: '，選擇建立自訂 MCP 連線。',
    extraSteps: [
      '貼上上方 Remote MCP 端點網址，驗證方式保留 OAuth 自動偵測。',
      '於 Growpilot 授權確認頁勾選唯讀或完整讀寫權限，隨時可於下方列表撤銷。',
    ],
  },
  {
    id: 'claude',
    label: 'Claude',
    icon: 'hub',
    setupUrl: 'https://claude.ai/plugins',
    linkLabel: 'Claude 連線工具設定',
    step1Prefix: '前往 ',
    step1Suffix: '，點選新增自訂連線（Add custom connector）。',
    extraSteps: [
      '貼上上方 Remote MCP 端點網址，不需手動填寫 Client Secret 即可透過 OAuth 2.1 連線。',
      '依指示完成 Growpilot 登入與權限確認，即可於對話中讀取或管理您的資產。',
    ],
  },
  {
    id: 'cli',
    label: 'CLI / 桌面工具',
    icon: 'terminal',
    intro: '適用於 Antigravity、Gemini CLI、Claude Desktop、Cursor 與 Codex 等開發工具：',
    setupUrl: null,
    linkLabel: null,
    step1Prefix: null,
    step1Suffix: null,
    extraSteps: [
      '複製下方 OAuth 自動連線設定 JSON 貼入工具的 MCP 設定檔，首次連線將自動開啟瀏覽器授權。',
      '若您的工具僅支援靜態 Bearer 權杖，請切換至「個人存取權杖 (PAT)」分頁建立 fd_pat_… 金鑰。',
    ],
  },
];
