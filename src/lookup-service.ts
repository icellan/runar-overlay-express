import type {
  LookupService,
  LookupFormula,
  OutputAdmittedByTopic,
  OutputSpent,
  LookupServiceMetaData,
  AdmissionMode,
  SpendNotificationMode,
} from '@bsv/overlay';
import type { LookupQuestion } from '@bsv/sdk';
import type { RunarArtifact } from 'runar-sdk';
import { extractStateFromScript, extractConstructorArgs } from 'runar-sdk';
import type { StorageInterface, StorageRecord } from './storage.js';

export type StateMapper<T extends StorageRecord> = (input: {
  txid: string;
  outputIndex: number;
  satoshis: number;
  lockingScript: string;
  state: Record<string, unknown>;
  constructorArgs: Record<string, unknown>;
}) => T;

export interface GenericLookupOpts<T extends StorageRecord> {
  /** Topic name this service listens to. Records from other topics are ignored. */
  topic?: string;
  /**
   * Optional predicate: if it returns true for an existing record, the record
   * is kept on outputSpent rather than being deleted. The default is to delete
   * on every spend.
   */
  isTerminal?: (record: T) => boolean;
}

export abstract class GenericLookupService<T extends StorageRecord> implements LookupService {
  readonly admissionMode: AdmissionMode = 'locking-script';
  readonly spendNotificationMode: SpendNotificationMode = 'none';

  constructor(
    protected artifact: RunarArtifact,
    protected storage: StorageInterface<T>,
    protected stateMapper: StateMapper<T>,
    protected opts: GenericLookupOpts<T> = {},
  ) {}

  async outputAdmittedByTopic(payload: OutputAdmittedByTopic): Promise<void> {
    if (this.opts.topic && payload.topic !== this.opts.topic) return;
    if (payload.mode !== 'locking-script') return;

    const { txid, outputIndex, satoshis, lockingScript } = payload;
    const scriptHex = lockingScript.toHex();

    const state = extractStateFromScript(this.artifact, scriptHex);
    if (state === null) {
      console.warn(`[runar-overlay-express] No state found in ${txid}:${outputIndex}`);
      return;
    }

    const constructorArgs = extractConstructorArgs(this.artifact, scriptHex);

    const record = this.stateMapper({
      txid,
      outputIndex,
      satoshis,
      lockingScript: scriptHex,
      state: state as Record<string, unknown>,
      constructorArgs,
    });

    await this.storage.upsert(record);
  }

  async outputSpent(payload: OutputSpent): Promise<void> {
    const existing = await this.storage.findByOutpoint(payload.txid, payload.outputIndex);
    if (existing && this.opts.isTerminal?.(existing)) {
      return;
    }
    await this.storage.deleteByOutpoint(payload.txid, payload.outputIndex);
  }

  async outputEvicted(txid: string, outputIndex: number): Promise<void> {
    await this.storage.deleteByOutpoint(txid, outputIndex);
  }

  async outputNoLongerRetainedInHistory(
    txid: string,
    outputIndex: number,
    _topic: string,
  ): Promise<void> {
    await this.storage.deleteByOutpoint(txid, outputIndex);
  }

  abstract lookup(question: LookupQuestion): Promise<LookupFormula>;
  abstract getDocumentation(): Promise<string>;
  abstract getMetaData(): Promise<LookupServiceMetaData>;
}
