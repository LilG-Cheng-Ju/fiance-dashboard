export enum UserRole {
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  FRIEND = 'FRIEND',
  PAID = 'PAID',
  USER = 'USER',
}

export interface User {
  uid: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  last_login_at?: string;
  has_seen_friend_code_prompt?: boolean;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  isAnonymous: boolean;
}
