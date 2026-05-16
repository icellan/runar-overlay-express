import { describe, it, expect } from 'vitest';
import { Hash, Utils } from '@bsv/sdk';
import { pubkeyToPKH } from '../src/helpers.js';

describe('pubkeyToPKH', () => {
  it('matches Hash.hash160 of the pubkey bytes', () => {
    const pubkeyHex =
      '02b4632d08485ff1df2db55b9dafd23347d1c47a457072a1e87be26896549a8737';
    const expected = Utils.toHex(Hash.hash160(Utils.toArray(pubkeyHex, 'hex')));
    expect(pubkeyToPKH(pubkeyHex)).toBe(expected);
  });

  it('produces 40 hex chars (20 bytes)', () => {
    const pubkeyHex =
      '02b4632d08485ff1df2db55b9dafd23347d1c47a457072a1e87be26896549a8737';
    expect(pubkeyToPKH(pubkeyHex)).toHaveLength(40);
  });
});
