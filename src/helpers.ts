import { Hash, Utils } from '@bsv/sdk';
import type { RunarArtifact } from 'runar-sdk';
import { estimateCallFee } from 'runar-sdk';

export function pubkeyToPKH(pubkeyHex: string): string {
  return Utils.toHex(Hash.hash160(Utils.toArray(pubkeyHex, 'hex')));
}

export interface EstimateFeeForArtifactOpts {
  feeRate?: number;
  outputCount?: number;
  unlockingScriptLen?: number;
}

export function estimateFeeForArtifact(
  artifact: RunarArtifact,
  opts: EstimateFeeForArtifactOpts = {},
): number {
  const lockingLen = artifact.script.length / 2;
  const unlockingLen = opts.unlockingScriptLen ?? artifact.script.length / 4;
  const outputs = opts.outputCount ?? 1;
  const feeRate = opts.feeRate ?? 0.1;
  return estimateCallFee(lockingLen, unlockingLen, outputs, feeRate);
}
