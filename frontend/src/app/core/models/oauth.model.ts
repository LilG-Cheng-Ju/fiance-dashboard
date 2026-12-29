/** TypeScript contracts mirroring fastapi-core OAuth 2.1 consent & grant endpoints. */

export interface OAuthAuthorizePreview {
  request_id: string;
  client_id: string;
  client_name: string;
  redirect_uri: string;
  redirect_host: string;
  is_dynamic: boolean;
  requested_scopes: string[];
  available_scopes: string[];
  resource: string | null;
  expires_at: string;
}

export type OAuthDecisionChoice = 'approve' | 'deny';

export interface OAuthAuthorizeDecisionPayload {
  request_id: string;
  decision: OAuthDecisionChoice;
  approved_scopes: string[];
}

export interface OAuthAuthorizeDecisionResponse {
  redirect_to: string;
}

export interface OAuthGrantItem {
  id: string;
  client_id: string;
  client_name: string;
  is_dynamic: boolean;
  scopes: string[];
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}
