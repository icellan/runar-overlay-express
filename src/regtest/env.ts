import type { LookupService, TopicManager } from '@bsv/overlay';
import type { RunarArtifact } from 'runar-sdk';
import {
  startOverlayServer,
  type OverlayServerConfig,
  type OverlayServerHandle,
} from '../server.js';
import { mountDevSubmitRoute } from './dev-submit.js';
import { waitForOverlay, createRegtestProvider, type RegtestProviderOpts } from './node.js';
import type { RPCProvider } from 'runar-sdk';

export interface RegtestEnvConfig {
  port: number;
  mongoUri: string;
  mongoDbName: string;
  /** Compiled artifact used by the auto-mounted `/dev/submit` route. */
  artifact: RunarArtifact;
  /** Topic name to pass to `lookupService.outputAdmittedByTopic`. */
  topic: string;
  /** Lookup service to receive admitted outputs from `/dev/submit`. */
  lookupService: LookupService;
  /** Optional topic managers (not used in regtest engine, but forwarded for parity). */
  topicManagers?: Record<string, TopicManager>;
  /**
   * Hook for the caller to mount their own routes (game queries, SSE,
   * broadcast, stats, etc.). Invoked after `/dev/submit` is mounted.
   */
  registerRoutes: OverlayServerConfig['registerRoutes'];
  /** Regtest RPC endpoint overrides (used for the auto-created provider). */
  rpc?: RegtestProviderOpts;
}

export interface RegtestEnvHandle {
  baseUrl: string;
  handle: OverlayServerHandle;
  rpc: RPCProvider;
  stop(): Promise<void>;
}

/**
 * One-call regtest bootstrap for end-to-end overlay tests: boots
 * `startOverlayServer({ mode: 'regtest' })`, auto-mounts `/dev/submit`, waits
 * for `/stats`, and hands back the running overlay plus a configured
 * `RPCProvider`.
 */
export async function startRegtestEnv(config: RegtestEnvConfig): Promise<RegtestEnvHandle> {
  const handle = await startOverlayServer({
    mode: 'regtest',
    port: config.port,
    mongoUri: config.mongoUri,
    mongoDbName: config.mongoDbName,
    topicManagers: config.topicManagers,
    lookupServices: { default: config.lookupService },
    registerRoutes: async (ctx) => {
      mountDevSubmitRoute(ctx.app, {
        artifact: config.artifact,
        lookupService: config.lookupService,
        topic: config.topic,
      });
      await config.registerRoutes(ctx);
    },
  });

  const baseUrl = `http://localhost:${config.port}`;
  await waitForOverlay(baseUrl);
  const rpc = createRegtestProvider(config.rpc);

  return {
    baseUrl,
    handle,
    rpc,
    async stop() {
      await handle.close();
    },
  };
}
