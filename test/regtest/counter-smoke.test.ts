/**
 * Regtest e2e smoke test against a minimal stateful Counter contract.
 *
 * Requires:
 *   - BSV regtest node at RPC_URL (default http://localhost:18332)
 *   - MongoDB at MONGODB_URI (default mongodb://localhost:27017)
 *
 * When either is unreachable the suite is skipped (not failed), so
 * `pnpm run test:regtest` is safe to run on machines without Docker.
 */

import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { LookupQuestion } from '@bsv/sdk';
import {
  RunarContract,
  extractStateFromScript,
  type RPCProvider,
} from 'runar-sdk';
import type { RunarArtifact } from 'runar-ir-schema';
import { MongoClient } from 'mongodb';
import {
  compileContract,
  createRegtestProvider,
  createFundedRegtestWallet,
  isNodeAvailable,
  startRegtestEnv,
  submitToOverlay,
  type RegtestEnvHandle,
  type TestWallet,
} from '../../src/regtest/index.js';
import { GenericLookupService } from '../../src/lookup-service.js';
import type { StorageInterface, StorageRecord } from '../../src/storage.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const COUNTER_SOURCE = resolve(__dirname, 'fixtures', 'Counter.runar.ts');

const MONGO_URI = process.env.MONGODB_URI ?? 'mongodb://localhost:27017';
const MONGO_DB = `runar-overlay-express-smoke-${Date.now()}`;
const OVERLAY_PORT = Number(process.env.SMOKE_OVERLAY_PORT ?? 18099);
const TOPIC = 'tm_counter_smoke';

async function isMongoAvailable(): Promise<boolean> {
  const client = new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 1500 });
  try {
    await client.connect();
    await client.db('admin').command({ ping: 1 });
    return true;
  } catch {
    return false;
  } finally {
    try { await client.close(); } catch { /* ignore */ }
  }
}

const nodeUp = await isNodeAvailable();
const mongoUp = nodeUp ? await isMongoAvailable() : false;
const ready = nodeUp && mongoUp;

if (!ready) {
  const reason = !nodeUp
    ? `regtest node not reachable at ${process.env.RPC_URL ?? 'http://localhost:18332'}`
    : `MongoDB not reachable at ${MONGO_URI}`;
  // eslint-disable-next-line no-console
  console.log(`[counter-smoke] skipped — ${reason}`);
}

interface CounterRecord extends StorageRecord {
  count: bigint;
}

class MemoryStorage implements StorageInterface<CounterRecord> {
  private records = new Map<string, CounterRecord>();
  private key(txid: string, idx: number) { return `${txid}:${idx}`; }
  async upsert(record: CounterRecord): Promise<void> {
    this.records.set(this.key(record.txid, record.outputIndex), record);
  }
  async findByOutpoint(txid: string, idx: number): Promise<CounterRecord | null> {
    return this.records.get(this.key(txid, idx)) ?? null;
  }
  async deleteByOutpoint(txid: string, idx: number): Promise<void> {
    this.records.delete(this.key(txid, idx));
  }
  async count(): Promise<number> { return this.records.size; }
  list(): CounterRecord[] { return Array.from(this.records.values()); }
}

class CounterLookup extends GenericLookupService<CounterRecord> {
  async lookup(_question: LookupQuestion) { return [] as never; }
  async getDocumentation() { return 'counter smoke lookup'; }
  async getMetaData() { return { name: 'counter-smoke', shortDescription: 'smoke', version: '0.0.0', informationURL: '' }; }
}

describe.skipIf(!ready)('counter smoke (regtest)', () => {
  let artifact: RunarArtifact;
  let provider: RPCProvider;
  let wallet: TestWallet;
  let storage: MemoryStorage;
  let lookup: CounterLookup;
  let env: RegtestEnvHandle;

  beforeAll(async () => {
    artifact = compileContract(COUNTER_SOURCE);
    provider = createRegtestProvider();
    wallet = await createFundedRegtestWallet(provider);
    storage = new MemoryStorage();
    lookup = new CounterLookup(
      artifact,
      storage,
      ({ txid, outputIndex, satoshis, lockingScript, state }) => ({
        txid,
        outputIndex,
        satoshis,
        lockingScript,
        count: state.count as bigint,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      { topic: TOPIC },
    );

    env = await startRegtestEnv({
      port: OVERLAY_PORT,
      mongoUri: MONGO_URI,
      mongoDbName: MONGO_DB,
      artifact,
      topic: TOPIC,
      lookupService: lookup,
      registerRoutes: () => { /* dev-submit already mounted by startRegtestEnv */ },
    });
  }, 120_000);

  afterAll(async () => {
    if (env) await env.stop();
  });

  it('deploys, indexes via /dev/submit, increments, re-indexes new state', async () => {
    const contract = new RunarContract(artifact, [0n]);
    const { txid: deployTxid, tx: deployTx } = await contract.deploy(provider, wallet.signer, { satoshis: 1 });
    expect(deployTxid).toHaveLength(64);

    const deployHex = deployTx.raw ?? (await provider.getRawTransaction(deployTxid));
    await submitToOverlay(env.baseUrl, deployHex);

    const deployRecord = storage.list().find((r) => r.txid === deployTxid);
    expect(deployRecord, 'overlay should index the deploy output').toBeTruthy();
    expect(deployRecord!.count).toBe(0n);

    const { txid: incTxid, tx: incTx } = await contract.call(
      'increment',
      [],
      provider,
      wallet.signer,
      { satoshis: 1 },
    );
    expect(incTxid).toHaveLength(64);

    const incHex = incTx.raw ?? (await provider.getRawTransaction(incTxid));
    await submitToOverlay(env.baseUrl, incHex);

    const incRecord = storage.list().find((r) => r.txid === incTxid);
    expect(incRecord, 'overlay should index the increment continuation').toBeTruthy();
    expect(incRecord!.count).toBe(1n);

    // Sanity check: state extracted directly from the new continuation
    // locking script matches what the overlay indexed.
    const continuationScript = incTx.outputs[0]!.script;
    const onchainState = extractStateFromScript(artifact, continuationScript);
    expect(onchainState).not.toBeNull();
    expect((onchainState as { count: bigint }).count).toBe(1n);
  }, 300_000);
});
