export type OAuthScopeAccessLevel = 'read' | 'write';
export type GrantBrandKind = 'gemini' | 'chatgpt' | 'claude' | 'generic';

export interface OAuthScopeDescriptor {
  readonly scope: string;
  readonly label: string;
  readonly description: string;
  readonly icon: string;
  readonly accessLevel: OAuthScopeAccessLevel;
}

export interface OAuthScopeSummaryEntry {
  readonly key: string;
  readonly label: string;
  readonly accessLevel: OAuthScopeAccessLevel;
}

export const KNOWN_OAUTH_SCOPES: readonly string[] = [
  'assets:read',
  'assets:write',
  'transactions:read',
  'transactions:write',
  'snapshots:read',
];

const KNOWN_SCOPE_SET = new Set<string>(KNOWN_OAUTH_SCOPES);

const KNOWN_SCOPES: Readonly<Record<string, Omit<OAuthScopeDescriptor, 'scope'>>> = {
  'assets:read': {
    label: '檢視資產與投資組合',
    description: '讀取您的資產清單、多幣別餘額與投資組合淨值摘要',
    icon: 'account_balance_wallet',
    accessLevel: 'read',
  },
  'assets:write': {
    label: '新增、修改與刪除資產',
    description: '建立、更新、結清或刪除您的資產與持倉紀錄',
    icon: 'edit_note',
    accessLevel: 'write',
  },
  'transactions:read': {
    label: '檢視交易紀錄',
    description: '讀取買賣、存取款、轉帳與移動平均成本帳本明細',
    icon: 'receipt_long',
    accessLevel: 'read',
  },
  'transactions:write': {
    label: '新增與刪除交易',
    description: '記錄買賣交易、資金轉帳、調整或刪除帳本異動',
    icon: 'sync_alt',
    accessLevel: 'write',
  },
  'snapshots:read': {
    label: '檢視淨值快照歷史',
    description: '讀取每日資產淨值趨勢與歷史資產配置快照',
    icon: 'show_chart',
    accessLevel: 'read',
  },
};

/** Return true if the scope is one of the 5 supported Growpilot financial scopes. */
export function isKnownOAuthScope(scope: string): boolean {
  return KNOWN_SCOPE_SET.has(scope);
}

/** Resolve Traditional Chinese display metadata for a Growpilot financial OAuth scope. */
export function describeOAuthScope(scope: string): OAuthScopeDescriptor {
  const known = KNOWN_SCOPES[scope];
  if (known) {
    return { scope, ...known };
  }
  const isWrite = scope.endsWith(':write');
  return {
    scope,
    label: scope,
    description: isWrite ? '允許修改此範圍相關資料' : '允許檢視此範圍相關資料',
    icon: 'key',
    accessLevel: isWrite ? 'write' : 'read',
  };
}

/** Infer a known AI assistant platform icon kind from a self-reported OAuth client_name. */
export function resolveGrantBrandKind(clientName: string): GrantBrandKind {
  const normalized = clientName.trim().toLowerCase();
  if (normalized.includes('claude') || normalized.includes('anthropic')) {
    return 'claude';
  }
  if (normalized.includes('chatgpt') || normalized.includes('openai')) {
    return 'chatgpt';
  }
  if (
    normalized.includes('gemini') ||
    normalized.includes('google') ||
    normalized.includes('antigravity')
  ) {
    return 'gemini';
  }
  return 'generic';
}

/**
 * Collapse granular financial OAuth scopes into calm Traditional Chinese domain summaries
 * (e.g., `assets:read` + `assets:write` -> "資產（可編輯）") while preserving unknown scopes.
 */
export function summarizeOAuthScopes(
  scopes: readonly string[],
): readonly OAuthScopeSummaryEntry[] {
  const set = new Set(scopes);
  const entries: OAuthScopeSummaryEntry[] = [];

  if (set.has('assets:write')) {
    entries.push({ key: 'assets', label: '資產（可編輯）', accessLevel: 'write' });
  } else if (set.has('assets:read')) {
    entries.push({ key: 'assets', label: '資產（唯讀）', accessLevel: 'read' });
  }

  if (set.has('transactions:write')) {
    entries.push({ key: 'transactions', label: '交易帳本（可編輯）', accessLevel: 'write' });
  } else if (set.has('transactions:read')) {
    entries.push({ key: 'transactions', label: '交易帳本（唯讀）', accessLevel: 'read' });
  }

  if (set.has('snapshots:read')) {
    entries.push({ key: 'snapshots', label: '淨值快照（唯讀）', accessLevel: 'read' });
  }

  for (const scope of scopes) {
    if (!isKnownOAuthScope(scope)) {
      entries.push({
        key: scope,
        label: scope,
        accessLevel: scope.endsWith(':write') ? 'write' : 'read',
      });
    }
  }

  return entries;
}
