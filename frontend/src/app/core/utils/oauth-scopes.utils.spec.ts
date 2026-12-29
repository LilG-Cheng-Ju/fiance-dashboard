import {
  describeOAuthScope,
  resolveGrantBrandKind,
  summarizeOAuthScopes,
} from './oauth-scopes.utils';

describe('oauth-scopes.utils', () => {
  it('describes all five Growpilot financial scopes in Traditional Chinese without raw enum labels', () => {
    const scopes = [
      'assets:read',
      'assets:write',
      'transactions:read',
      'transactions:write',
      'snapshots:read',
    ];

    for (const scope of scopes) {
      const desc = describeOAuthScope(scope);
      expect(desc.scope).toBe(scope);
      expect(desc.label).not.toBe(scope);
      expect(desc.description.length).toBeGreaterThan(0);
      expect(desc.accessLevel).toBe(scope.endsWith(':write') ? 'write' : 'read');
    }

    const unknown = describeOAuthScope('custom:write');
    expect(unknown.label).toBe('custom:write');
    expect(unknown.accessLevel).toBe('write');
  });

  it('summarizes read and write scopes into concise Traditional Chinese domain labels', () => {
    expect(
      summarizeOAuthScopes([
        'assets:read',
        'assets:write',
        'transactions:read',
        'snapshots:read',
      ]),
    ).toEqual([
      { key: 'assets', label: '資產（可編輯）', accessLevel: 'write' },
      { key: 'transactions', label: '交易帳本（唯讀）', accessLevel: 'read' },
      { key: 'snapshots', label: '淨值快照（唯讀）', accessLevel: 'read' },
    ]);

    expect(summarizeOAuthScopes(['assets:read', 'transactions:write'])).toEqual([
      { key: 'assets', label: '資產（唯讀）', accessLevel: 'read' },
      { key: 'transactions', label: '交易帳本（可編輯）', accessLevel: 'write' },
    ]);
  });

  it('classifies known AI client brand names safely', () => {
    expect(resolveGrantBrandKind('Claude Desktop')).toBe('claude');
    expect(resolveGrantBrandKind('ChatGPT Connector')).toBe('chatgpt');
    expect(resolveGrantBrandKind('Gemini CLI')).toBe('gemini');
    expect(resolveGrantBrandKind('Custom MCP Client')).toBe('generic');
  });
});
