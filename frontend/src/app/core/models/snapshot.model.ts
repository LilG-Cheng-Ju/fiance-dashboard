export interface AssetSnapshot {
  snapshot_date: string;
  total_net_worth: number;
  breakdown: Record<string, number>;
}
