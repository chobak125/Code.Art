export type UserRole = 'user' | 'admin';
export type ClientType = 'web' | 'desktop';
export type CreditLedgerKind =
  'signup_bonus' | 'plan_purchase' | 'topup' | 'ai_reserve' | 'ai_usage_adjust' | 'admin_grant' | 'refund';
export type BilledMode = 'credits' | 'admin_exempt' | 'byok' | 'open';
export type PaymentOrderStatus = 'pending' | 'paid' | 'failed' | 'cancelled';

export interface DbQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface DbExecutor {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<DbQueryResult<T>>;
}

export interface DbBackend extends DbExecutor {
  withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: UserRole;
  credit_balance: number;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  creditBalance: number;
  isActive: boolean;
  createdAt: string;
}

export interface SessionRow {
  id: string;
  token_hash: string;
  user_id: string;
  client_type: ClientType;
  expires_at: Date | string;
  created_at: Date | string;
  last_seen_at: Date | string;
}

export interface PlanRow {
  id: string;
  slug: string;
  name_fa: string;
  description_fa: string;
  price_rials: string | number;
  monthly_credits: number;
  duration_days: number;
  is_active: boolean;
  features_json: string[];
  sort_order: number;
  created_at: Date | string;
}

export interface SubscriptionRow {
  id: string;
  user_id: string;
  plan_id: string;
  status: 'active' | 'expired' | 'cancelled';
  starts_at: Date | string;
  expires_at: Date | string;
  created_at: Date | string;
}

export interface CreditLedgerRow {
  id: string;
  user_id: string;
  amount: number;
  balance_after: number;
  kind: CreditLedgerKind;
  reference_id: string | null;
  description: string;
  created_at: Date | string;
}

export interface UsageLogRow {
  id: string;
  user_id: string | null;
  chat_id: string | null;
  provider: string;
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  credit_cost: number;
  billed_mode: BilledMode;
  run_id: string | null;
  reservation_id: string | null;
  auxiliary_calls: Array<Record<string, unknown>>;
  usage_source: string;
  created_at: Date | string;
}

export interface PaymentOrderRow {
  id: string;
  user_id: string;
  plan_id: string | null;
  order_type: 'plan' | 'topup';
  amount_rials: string | number;
  credits_amount: number;
  gateway: string;
  authority: string | null;
  ref_id: string | null;
  status: PaymentOrderStatus;
  created_at: Date | string;
  verified_at: Date | string | null;
  idempotency_key?: string | null;
}

export interface UserEntitlementRow {
  id: string;
  user_id: string;
  entitlement: 'personal_api' | 'codex';
  starts_at: Date | string;
  expires_at: Date | string;
  source: string;
  reference_id: string | null;
  created_at: Date | string;
}

export interface ProjectRow {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  description: string | null;
  active_chat_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ChatRow {
  id: string;
  user_id: string;
  project_id: string | null;
  url_id: string;
  description: string | null;
  metadata_json: Record<string, unknown> | null;
  snapshot_json: Record<string, unknown> | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface MessageRow {
  id: string;
  chat_id: string;
  sort_order: number;
  role: string;
  content_json: Record<string, unknown>;
  created_at: Date | string;
}
