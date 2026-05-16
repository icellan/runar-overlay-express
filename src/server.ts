import { mkdirSync } from 'fs';
import express, { type Express } from 'express';
import OverlayExpress from '@bsv/overlay-express';
import { MongoClient, type Db } from 'mongodb';
import { WhatsOnChain, FetchHttpClient, Transaction } from '@bsv/sdk';
import type { TopicManager } from '@bsv/overlay';

export type OverlayServerMode = 'regtest' | 'production';

export interface OverlayServerConfig {
  mode: OverlayServerMode;
  port: number;
  /** Mongo connection string. Required for both modes. */
  mongoUri: string;
  /** Mongo database name. */
  mongoDbName: string;
  /** Server private key (compressed hex). Required for production mode; ignored in regtest. */
  privateKey?: string;
  /** Public hosting URL announced by the overlay engine. Required for production. */
  hostingUrl?: string;
  /**
   * Per-topic managers + lookup services. Only registered in production mode.
   * In regtest mode the engine is not started, so these are ignored.
   */
  topicManagers?: Record<string, TopicManager>;
  lookupServices?: Record<string, import('@bsv/overlay').LookupService>;
  /** Knex config for the overlay engine state DB. Defaults to local SQLite. Only used in production. */
  knex?: unknown;
  /** Optional WoC network for chain tracker. Defaults to 'main'. */
  chainTrackerNetwork?: 'main' | 'test' | 'stn';
  /**
   * Hook called once the underlying Express app exists. Mount app-level
   * routes here (the package supplies mountSSERoute/mountBroadcastRoute/
   * mountTxHexRoute helpers).
   */
  registerRoutes: (ctx: { app: Express; db: Db; engine?: unknown }) => Promise<void> | void;
  /** Convert engine.submit input from EF (0x00 prefix) to BEEF before processing. Production only. */
  patchSubmitEFToBEEF?: boolean;
  /** Disable advertiser/broadcaster on the engine. Production only. Default true. */
  disableAdvertiser?: boolean;
}

export interface OverlayServerHandle {
  app: Express;
  db: Db;
  mongoClient: MongoClient;
  engine?: unknown;
  close(): Promise<void>;
}

function applyCors(app: Express): void {
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
}

export async function startOverlayServer(
  config: OverlayServerConfig,
): Promise<OverlayServerHandle> {
  const mongoClient = new MongoClient(config.mongoUri);
  await mongoClient.connect();
  const db = mongoClient.db(config.mongoDbName);

  if (config.mode === 'regtest') {
    const app = express();
    app.use(express.json());
    applyCors(app);

    await config.registerRoutes({ app, db });

    await new Promise<void>((resolve) => {
      app.listen(config.port, () => resolve());
    });

    console.log(`[runar-overlay-express] regtest server listening on port ${config.port}`);

    return {
      app,
      db,
      mongoClient,
      async close() {
        await mongoClient.close();
      },
    };
  }

  if (!config.privateKey) {
    throw new Error('startOverlayServer: privateKey required in production mode');
  }
  if (!config.hostingUrl) {
    throw new Error('startOverlayServer: hostingUrl required in production mode');
  }

  mkdirSync('./data', { recursive: true });
  const knex = config.knex ?? {
    client: 'better-sqlite3',
    connection: { filename: './data/overlay.db' },
    useNullAsDefault: true,
  };

  const overlay = new OverlayExpress(
    config.mongoDbName,
    config.privateKey,
    config.hostingUrl,
  );
  overlay.configurePort(config.port);
  overlay.configureKnex(knex as never);
  await overlay.configureMongo(config.mongoUri);

  for (const [name, tm] of Object.entries(config.topicManagers ?? {})) {
    overlay.configureTopicManager(name, tm);
  }
  for (const [name, ls] of Object.entries(config.lookupServices ?? {})) {
    overlay.configureLookupService(name, ls);
  }
  overlay.configureEnableGASPSync(false);
  overlay.configureChainTracker(
    new WhatsOnChain(config.chainTrackerNetwork ?? 'main', {
      httpClient: new FetchHttpClient(fetch),
    }),
  );

  await overlay.configureEngine();

  const engine = (overlay as unknown as { engine: Record<string, unknown> }).engine;

  if (config.disableAdvertiser !== false) {
    engine.advertiser = undefined;
    engine.broadcaster = undefined;
  }

  if (config.patchSubmitEFToBEEF) {
    const origSubmit = (engine.submit as Function).bind(engine);
    (engine as { submit: Function }).submit = async function (
      taggedBEEF: { beef?: number[] },
      ...args: unknown[]
    ) {
      if (taggedBEEF && Array.isArray(taggedBEEF.beef) && taggedBEEF.beef[0] === 0x00) {
        try {
          const tx = Transaction.fromEF(taggedBEEF.beef);
          taggedBEEF.beef = tx.toBEEF(true);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn('[runar-overlay-express] EF->BEEF conversion failed:', msg);
        }
      }
      return origSubmit(taggedBEEF, ...args);
    };
  }

  const app = (overlay as unknown as { app?: Express }).app;
  if (!app) {
    throw new Error('startOverlayServer: overlay-express did not expose an Express app');
  }
  app.use(express.json());
  applyCors(app);

  await config.registerRoutes({ app, db, engine });

  await overlay.start();
  console.log(`[runar-overlay-express] production server listening on port ${config.port}`);

  return {
    app,
    db,
    mongoClient,
    engine,
    async close() {
      await mongoClient.close();
    },
  };
}
