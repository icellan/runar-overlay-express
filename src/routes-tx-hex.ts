import type { Express, Request, Response } from 'express';
import { Transaction } from '@bsv/sdk';

export type TxHexRouteOpts =
  | {
      mode: 'regtest';
      path?: string;
      rpcUrl: string;
      rpcUser: string;
      rpcPass: string;
    }
  | {
      mode: 'production';
      path?: string;
      /** Overlay engine instance (from `(server as any).engine`). */
      engine: {
        managers?: Record<string, unknown>;
        getUTXOHistory?: (q: { txid: string; outputIndex: number }) => Promise<number[] | null | undefined>;
      };
      /** Override the WhatsOnChain fallback URL prefix. Defaults to mainnet. */
      whatsOnChainUrl?: string;
    };

async function rpcCall(
  url: string,
  user: string,
  pass: string,
  method: string,
  ...params: unknown[]
): Promise<unknown> {
  const auth = Buffer.from(`${user}:${pass}`).toString('base64');
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
    body: JSON.stringify({ jsonrpc: '1.0', id: 'overlay', method, params }),
    signal: AbortSignal.timeout(600_000),
  });
  const json = (await resp.json()) as { result: unknown; error: { message?: string } | null };
  if (json.error) {
    throw new Error(`RPC ${method}: ${json.error.message ?? JSON.stringify(json.error)}`);
  }
  return json.result;
}

export function mountTxHexRoute(app: Express, opts: TxHexRouteOpts): void {
  const path = opts.path ?? '/api/tx/:txid/hex';

  if (opts.mode === 'regtest') {
    app.get(path, async (req: Request, res: Response) => {
      try {
        const hex = (await rpcCall(
          opts.rpcUrl,
          opts.rpcUser,
          opts.rpcPass,
          'getrawtransaction',
          req.params.txid,
          false,
        )) as string;
        res.type('text/plain').send(hex);
      } catch {
        res.status(404).send('not found');
      }
    });
    return;
  }

  const wocPrefix = opts.whatsOnChainUrl ?? 'https://api.whatsonchain.com/v1/bsv/main';

  app.get(path, async (req: Request, res: Response) => {
    const txid = req.params.txid ?? '';
    try {
      if (opts.engine?.managers && opts.engine.getUTXOHistory) {
        for (const mgr of Object.values(opts.engine.managers) as Array<{ storage?: { findOutput?: unknown } }>) {
          if (mgr?.storage?.findOutput) {
            try {
              const beef = await opts.engine.getUTXOHistory({ txid, outputIndex: 0 });
              if (beef) {
                const tx = Transaction.fromBEEF(beef);
                res.type('text/plain').send(tx.toHex());
                return;
              }
            } catch {
              /* fall through to WoC */
            }
          }
        }
      }
      try {
        const wocResp = await fetch(`${wocPrefix}/tx/${txid}/hex`);
        if (wocResp.ok) {
          const hex = await wocResp.text();
          res.type('text/plain').send(hex);
          return;
        }
      } catch {
        /* fall through */
      }
      res.status(404).send('not found');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).send(msg);
    }
  });
}
