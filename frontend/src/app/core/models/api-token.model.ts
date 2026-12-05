export interface ApiTokenItem {
  id: string;
  name: string;
  token_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface ApiTokenCreated extends ApiTokenItem {
  plaintext_token: string;
}

export interface ApiTokenCreatePayload {
  name: string;
  scopes?: string[];
  expires_at?: string | null;
}
