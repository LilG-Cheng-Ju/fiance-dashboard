import { TransactionType } from './asset.model';

/** Transaction record returned by the backend (`schemas.TransactionResponse`). */
export interface Transaction {
  id: number;
  asset_id: number;
  transaction_type: TransactionType;
  amount: number;
  quantity_change: number;
  balance_after: number;
  realized_pnl?: number;
  exchange_rate: number;
  source_amount?: number;
  source_currency?: string;
  note?: string;
  transaction_date: string;
  related_transaction_id?: number;
}

/** Payload for creating a transaction (`schemas.TransactionCreate`). */
export interface TransactionCreate {
  asset_id: number;
  transaction_type: TransactionType;
  /** Signed native book-value delta (negative for buys/outflows, positive for sells/inflows). */
  amount: number;
  /** Signed quantity delta; backend defaults omitted values to 0.0. */
  quantity_change?: number;
  price_at_transaction?: number;
  exchange_rate?: number;
  source_amount?: number;
  source_currency?: string;
  source_asset_id?: number | null;
  note?: string;
  transaction_date?: string;
  related_transaction_id?: number;
}
