# runar-overlay-express

Overlay node framework for [Runar](https://github.com/icellan/runar) stateful smart contracts on BSV.

Provides the generic plumbing every Runar overlay node needs: SSE hub, signed-broadcast envelope verification, a topic-manager factory, an abstract lookup-service base class, and a unified regtest+production server bootstrap on top of `@bsv/overlay-express`.

> **Status:** `0.3.1`. The API may evolve. As of `0.2.0`, `signEnvelope`/`verifyEnvelope`/`canonicalJson`/`pubkeyToPKH`/`estimateFeeForArtifact` are thin re-exports from `runar-sdk` — the SDK is now the canonical home. Importing them from `runar-overlay-express` / `runar-overlay-express/client` continues to work.

## Install

```bash
pnpm add runar-overlay-express
```

Peer requirements: Node 18+, MongoDB. For production mode, a SQLite/MySQL/Postgres database for overlay-engine state.

## Quick start — server

```typescript
import {
  startOverlayServer,
  createTopicManager,
  mountSSERoute,
  mountBroadcastRoute,
  mountTxHexRoute,
} from 'runar-overlay-express';
import { artifact } from './artifact.js';
import { MyLookupService } from './MyLookupService.js';
import { MyStorage } from './MyStorage.js';

await startOverlayServer({
  mode: process.env.REGTEST === 'true' ? 'regtest' : 'production',
  port: 8081,
  mongoUri: process.env.MONGODB_URI!,
  mongoDbName: 'my-app',
  privateKey: process.env.OVERLAY_PRIVATE_KEY,
  hostingUrl: process.env.OVERLAY_HOSTING_URL,
  topicManagers: {
    tm_myapp: createTopicManager(artifact, { topicName: 'tm_myapp' }),
  },
  lookupServices: {
    ls_myapp: new MyLookupService(artifact, new MyStorage(/* db wired in callback */)),
  },
  async registerRoutes({ app, db, engine }) {
    const storage = new MyStorage(db);
    const hub = mountSSERoute(app, {
      path: '/api/games/:roomId/events',
      initialState: (roomId) => storage.findByTxid(roomId),
    });
    mountBroadcastRoute(app, {
      path: '/api/games/:roomId/broadcast',
      hub,
      getAllowedKeys: async (roomId) => {
        const g = await storage.findByTxid(roomId);
        return g ? [g.playerX, g.playerO].filter(Boolean) : null;
      },
      onBroadcast: (state) => storage.upsert(state),
    });
    if (engine) {
      mountTxHexRoute(app, { mode: 'production', engine });
    } else {
      mountTxHexRoute(app, {
        mode: 'regtest',
        rpcUrl: process.env.RPC_URL!,
        rpcUser: process.env.RPC_USER!,
        rpcPass: process.env.RPC_PASS!,
      });
    }
  },
});
```

## Quick start — client

```typescript
import { signEnvelope, canonicalJson } from 'runar-overlay-express/client';
import { walletSigner } from './wallet.js';

const env = await signEnvelope({
  data: { roomId, game },
  signer: walletSigner,
});
await fetch(`${OVERLAY_URL}/api/games/${roomId}/broadcast`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(env),
});
```

## API summary

### Server entry (`runar-overlay-express`)

- `startOverlayServer(config)` — unified regtest+production bootstrap. Both modes connect to MongoDB and invoke `registerRoutes`. Production additionally configures the `@bsv/overlay-express` engine, knex, chain tracker, and `EF→BEEF` submit patch.
- `createTopicManager(artifact, opts?)` — generic `TopicManager` factory using `matchesArtifact`.
- `GenericLookupService<T>` — abstract base. Subclass to implement `lookup`, `getDocumentation`, `getMetaData`. Wires `outputAdmittedByTopic` to a `StateMapper<T>` callback you supply, and `outputSpent`/`outputEvicted`/`outputNoLongerRetainedInHistory` to `storage.deleteByOutpoint` (with optional `isTerminal` predicate to preserve terminal records).
- `StorageInterface<T extends StorageRecord>` — the minimum storage shape the lookup service requires.
- `SSEHub<R>` — in-memory pub/sub keyed by `roomId`.
- `mountSSERoute(app, opts?)` — `GET <path>` SSE endpoint backed by the hub.
- `mountBroadcastRoute(app, opts)` — `POST <path>` signed-envelope verifier that broadcasts and (optionally) persists.
- `mountTxHexRoute(app, opts)` — `GET <path>` raw-tx-hex endpoint. Regtest mode uses Bitcoin RPC; production mode reads engine UTXO history and falls back to WhatsOnChain.

### Envelope helpers (`runar-overlay-express` and `runar-overlay-express/client`)

- `canonicalJson(value)`
- `signEnvelope({ data, signer, ttlMs? })` → `SignedEnvelope`
- `verifyEnvelope({ envelope, expectedKeys?, clockSkewMs? })` → `{ ok: true, data, pubkey } | { ok: false, reason }`
- `pubkeyToPKH(pubkeyHex)` → 40-char hex
- `estimateFeeForArtifact(artifact, opts?)` → satoshis

These five helpers are re-exported from `runar-sdk` (canonical home). The signatures are unchanged.

## Tests

```bash
pnpm test            # unit + export tests (no external deps)
pnpm run test:regtest  # regtest e2e smoke test against a Counter fixture
```

`test:regtest` spins up an in-process overlay via `startRegtestEnv`, deploys a stateful Counter contract against a regtest BSV node, submits the deploy and increment txs via `/dev/submit`, and asserts the lookup service indexed the new state. The suite skips silently when the regtest node or MongoDB is unreachable.

## License

MIT
