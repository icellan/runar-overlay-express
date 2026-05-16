import type { Express } from 'express';
import type { LookupService } from '@bsv/overlay';
import { Transaction } from '@bsv/sdk';
import { matchesArtifact, type RunarArtifact } from 'runar-sdk';

export interface MountDevSubmitOpts {
  /** Compiled artifact used to filter admissible outputs. */
  artifact: RunarArtifact;
  /** Lookup service to notify for each admissible output. */
  lookupService: LookupService;
  /** Topic name passed through to `outputAdmittedByTopic`. */
  topic: string;
  /** Override the route path. Defaults to `/dev/submit`. */
  path?: string;
}

/**
 * Mount a regtest-only debug route that replays a raw transaction through the
 * lookup service. Mirrors the real overlay engine path
 * (TopicManager.identifyAdmissibleOutputs → LookupService.outputAdmittedByTopic)
 * but bypasses BEEF/proof verification — handy in regtest where merkle roots
 * are not available.
 */
export function mountDevSubmitRoute(app: Express, opts: MountDevSubmitOpts): void {
  const path = opts.path ?? '/dev/submit';
  app.post(path, async (req, res) => {
    try {
      const { txHex } = (req.body ?? {}) as { txHex?: string };
      if (!txHex) return res.status(400).json({ error: 'missing txHex' });
      const tx = Transaction.fromHex(txHex);
      const txid = tx.id('hex');
      let admitted = 0;
      for (let i = 0; i < tx.outputs.length; i++) {
        const output = tx.outputs[i];
        if (!output?.lockingScript) continue;
        const scriptHex = output.lockingScript.toHex();
        if (matchesArtifact(opts.artifact, scriptHex)) {
          await opts.lookupService.outputAdmittedByTopic({
            txid,
            outputIndex: i,
            topic: opts.topic,
            satoshis: output.satoshis ?? 0,
            lockingScript: output.lockingScript as never,
            mode: 'locking-script' as never,
          });
          admitted++;
        }
      }
      res.json({ status: 'ok', txid, admitted });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: msg });
    }
  });
}
