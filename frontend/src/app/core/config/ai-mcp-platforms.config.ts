export type AiMcpPlatformId = 'gemini' | 'chatgpt' | 'claude' | 'cli';

export interface AiMcpPlatformGuide {
  readonly id: AiMcpPlatformId;
  readonly label: string;
  readonly iconSrc?: string;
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
    iconSrc: 'icons/brands/gemini.svg',
    setupUrl: 'https://gemini.google.com/customize/connectors',
    linkLabel: 'Gemini 自訂連結器',
    step1Prefix: '開啟',
    step1Suffix: '，點「+ 自訂」',
    extraSteps: [
      '貼上上方的 MCP 網址（Client ID / Secret 留空）',
      '登入並確認要開放的權限',
    ],
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    setupUrl: 'https://chatgpt.com/plugins',
    linkLabel: 'ChatGPT 連線工具',
    step1Prefix: '開啟',
    step1Suffix: '，選擇建立自訂 MCP 連線',
    extraSteps: [
      '貼上上方的 MCP 網址（驗證保留 OAuth 自動偵測）',
      '登入並確認要開放的權限',
    ],
  },
  {
    id: 'claude',
    label: 'Claude',
    iconSrc: 'icons/brands/claude.svg',
    setupUrl: 'https://claude.ai/plugins',
    linkLabel: 'Claude 連線工具',
    step1Prefix: '開啟',
    step1Suffix: '，點「Add custom connector」',
    extraSteps: [
      '貼上上方的 MCP 網址（Client Secret 留空）',
      '登入並確認要開放的權限',
    ],
  },
  {
    id: 'cli',
    label: 'CLI / 桌面',
    intro: '適用於 Antigravity、Gemini CLI、Claude Desktop、Cursor 與 Codex：',
    setupUrl: null,
    linkLabel: null,
    step1Prefix: null,
    step1Suffix: null,
    extraSteps: [
      '複製下方 OAuth 設定 JSON 貼入工具的 MCP 設定檔，首次連線會開啟瀏覽器授權',
      '若工具僅支援靜態 Bearer 金鑰，請切換至「存取金鑰」建立 fd_pat_…',
    ],
  },
];
