import { Transaction } from '@bsv/sdk';
import type { TopicManager, AdmittanceInstructions } from '@bsv/overlay';
import type { RunarArtifact } from 'runar-sdk';
import { matchesArtifact } from 'runar-sdk';

export interface CreateTopicManagerOpts {
  filter?: (scriptHex: string) => boolean;
  documentation?: string;
  topicName?: string;
}

export function createTopicManager(
  artifact: RunarArtifact,
  opts: CreateTopicManagerOpts = {},
): TopicManager {
  return {
    async identifyAdmissibleOutputs(
      beef: number[],
      _previousCoins: number[],
    ): Promise<AdmittanceInstructions> {
      const outputsToAdmit: number[] = [];
      try {
        const tx = Transaction.fromBEEF(beef);
        for (let i = 0; i < tx.outputs.length; i++) {
          const output = tx.outputs[i];
          if (!output || !output.lockingScript) continue;
          const scriptHex = output.lockingScript.toHex();
          if (matchesArtifact(artifact, scriptHex) && (!opts.filter || opts.filter(scriptHex))) {
            outputsToAdmit.push(i);
          }
        }
      } catch (err) {
        console.error('[runar-overlay-express] topicManager: BEEF parse failed:', err);
      }
      return { outputsToAdmit, coinsToRetain: [] };
    },
    async getDocumentation(): Promise<string> {
      return opts.documentation ?? 'Generic Runar stateful contract topic manager.';
    },
    async getMetaData() {
      return {
        name: opts.topicName ?? 'runar-stateful',
        shortDescription: 'Runar contract instances',
      };
    },
  };
}
