import type { Express, Request, Response } from 'express';
import { SSEHub } from './sse-hub.js';

export interface SSERouteOpts {
  /** Express path. The first param of the path is treated as the roomId. Defaults to `/api/rooms/:roomId/events`. */
  path?: string;
  /** Optional initial-state fetcher invoked when no cached state exists for the room. */
  initialState?: (roomId: string) => Promise<object | null | undefined>;
  /** Shared hub. If not supplied, a fresh hub is created and returned. */
  hub?: SSEHub<Response>;
}

export function mountSSERoute(app: Express, opts: SSERouteOpts = {}): SSEHub<Response> {
  const hub = opts.hub ?? new SSEHub<Response>();
  const path = opts.path ?? '/api/rooms/:roomId/events';

  app.get(path, async (req: Request, res: Response) => {
    const roomId = req.params.roomId ?? Object.values(req.params)[0] ?? '';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*',
    });
    const cached = hub.getLastState(roomId);
    if (cached) {
      res.write(`data: ${JSON.stringify(cached)}\n\n`);
    } else if (opts.initialState) {
      try {
        const initial = await opts.initialState(roomId);
        if (initial) res.write(`data: ${JSON.stringify(initial)}\n\n`);
      } catch {
        /* ignore — keep the stream open */
      }
    }
    hub.subscribe(roomId, res);
    req.on('close', () => hub.unsubscribe(roomId, res));
  });

  return hub;
}
