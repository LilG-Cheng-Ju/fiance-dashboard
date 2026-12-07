export enum AssetType {
  CASH = 'CASH',
  STOCK = 'STOCK',
  CRYPTO = 'CRYPTO',
  GOLD = 'GOLD',
  LIABILITY = 'LIABILITY',
  CREDIT_CARD = 'CREDIT_CARD',
  PENDING = 'PENDING',
}

export enum AssetStatus {
  ACTIVE = 'ACTIVE',
  ARCHIVED = 'ARCHIVED',
}

export enum TransactionType {
  INITIAL = 'INITIAL',
  DEPOSIT = 'DEPOSIT',
  WITHDRAW = 'WITHDRAW',
  BUY = 'BUY',
  SELL = 'SELL',
  DIVIDEND = 'DIVIDEND',
  TRANSFER_OUT = 'TRANSFER_OUT',
  TRANSFER_IN = 'TRANSFER_IN',
  ADJUSTMENT = 'ADJUSTMENT',
  INTEREST = 'INTEREST',
}

export interface AssetMetadata {
  region?: string;
  website?: string | null;
  logo_url?: string | null;
  unit?: string;
  note?: string;
  [key: string]: unknown;
}

export interface Asset {
  id: number;
  name: string;
  asset_type: AssetType;
  status: AssetStatus;

  currency: string;
  symbol?: string | null;

  quantity: number;
  average_cost: number;
  book_value: number;

  include_in_net_worth: boolean;
  meta_data?: AssetMetadata;
}

/** UI display model extending Asset with computed market valuation and PnL metrics. */
export interface AssetView extends Asset {
  marketPrice: number;
  nativeMarketValue: number;
  baseMarketValue: number | null;
  baseBookValue?: number | null;
  displayCurrency: string;
  displayAmount: number | null;
  unrealizedPnl: number | null;
  returnRate: number;
  exchangeRate: number | null;
  fxUnavailable?: boolean;
  totalPnl?: number;
  totalReturnRate?: number;
  avgExchangeRate?: number;
}

export interface AssetCreate {
  name: string;
  asset_type: AssetType;
  currency: string;
  symbol?: string | null;

  initial_total_cost: number;
  initial_quantity: number;

  transaction_time?: string;
  include_in_net_worth: boolean;

  source_asset_id?: number | null;
  source_amount?: number | null;
  source_currency?: string | null;
  exchange_rate?: number | null;

  meta_data?: AssetMetadata;
}

export interface AssetUpdate {
  name?: string;
  symbol?: string | null;
  include_in_net_worth?: boolean;
  meta_data?: AssetMetadata;
}
