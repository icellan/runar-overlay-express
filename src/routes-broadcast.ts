import type { Express, Request, Response } from 'express';
import type { SSEHub } from './sse-hub.js';
import { verifyEnvelope, type SignedEnvelope, type VerifyEnvelopeReason } from './envelope.js';
import type { StorageInterface, StorageRecord } from './storage.js';

export interface BroadcastRouteOpts<TState = Record<string, unknown>> {
  /** Express path. The first param of the path is treated as the roomId. */
  path?: string;
  /** SSE hub to broadcast to. */
  hub: SSEHub<Response>;
  /**
   * Resolve the allowlist of pubkeys permitted to broadcast for this room.
   * Return null/undefined to reject with 404 "room not found". Return an
   * empty array to reject any pubkey with 403.
   */
  getAllowedKeys: (roomId: string) => Promise<string[] | null | undefined>;
  /**
   * Validate that the verified payload contains the expected state shape and
   * return the parsed state, or throw to reject with 400.
   */
  parseState?: (payload: Record<string, unknown>, roomId: string) => TState;
  /**
   * Optional storage. When provided and `onBroadcast` is not set, the parsed
   * state is auto-persisted via `storage.upsert(state)` after broadcasting.
   */
  storage?: StorageInterface<TState & StorageRecord>;
  /**
   * Optional sink for persisting state alongside the SSE broadcast. Overrides
   * the default `storage.upsert` behavior when both are provided.
   */
  onBroadcast?: (state: TState, roomId: string, pubkey: string) => Promise<void> | void;
  /** Optional clock skew override (ms). Default 5000. */
  clockSkewMs?: number;
}

const REASON_STATUS: Record<VerifyEnvelopeReason, number> = {
  'missing-fields': 400,
  'expired': 400,
  'bad-json': 400,
  'envelope-mismatch': 400,
  'bad-sig': 401,
  'pubkey-not-allowed': 403,
};

export function mountBroadcastRoute<TState = Record<string, unknown>>(
  app: Express,
  opts: BroadcastRouteOpts<TState>,
): void {
  const path = opts.path ?? '/api/rooms/:roomId/broadcast';

  app.post(path, async (req: Request, res: Response) => {
    const roomId = req.params.roomId ?? Object.values(req.params)[0] ?? '';

    const allowed = await opts.getAllowedKeys(roomId);
    if (allowed === null || allowed === undefined) {
      return res.status(404).json({ error: 'room not found' });
    }

    const envelope = req.body as SignedEnvelope;
    const result = verifyEnvelope({
      envelope,
      expectedKeys: allowed,
      clockSkewMs: opts.clockSkewMs,
    });

    if (!result.ok) {
      return res.status(REASON_STATUS[result.reason!] ?? 400).json({ error: result.reason });
    }

    const data = result.data!;
    if (data.roomId !== undefined && data.roomId !== roomId) {
      return res.status(400).json({ error: 'roomId mismatch' });
    }

    let state: TState;
    try {
      state = opts.parseState
        ? opts.parseState(data, roomId)
        : (data as unknown as TState);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'invalid state';
      return res.status(400).json({ error: message });
    }

    opts.hub.broadcast(roomId, state as unknown as object);

    const sink = opts.onBroadcast
      ? () => opts.onBroadcast!(state, roomId, envelope.pubkey)
      : opts.storage
        ? () => opts.storage!.upsert(state as TState & StorageRecord)
        : null;

    if (sink) {
      try {
        await sink();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn('[runar-overlay-express] broadcast persist failed:', msg);
      }
    }

    res.json({ ok: true, roomId, state });
  });
}
