export interface StorageRecord {
  txid: string;
  outputIndex: number;
  satoshis: number;
  lockingScript: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StorageInterface<T extends StorageRecord> {
  upsert(record: T): Promise<void>;
  findByOutpoint(txid: string, outputIndex: number): Promise<T | null>;
  deleteByOutpoint(txid: string, outputIndex: number): Promise<void>;
  count(): Promise<number>;
}
