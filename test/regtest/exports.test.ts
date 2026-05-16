import { describe, it, expect } from 'vitest';
import * as regtest from '../../src/regtest/index.js';

describe('regtest entry', () => {
  it('exports the documented surface', () => {
    expect(typeof regtest.compileContract).toBe('function');
    expect(typeof regtest.createRegtestProvider).toBe('function');
    expect(typeof regtest.mineBlocks).toBe('function');
    expect(typeof regtest.getBlockCount).toBe('function');
    expect(typeof regtest.isNodeAvailable).toBe('function');
    expect(typeof regtest.fundAddress).toBe('function');
    expect(typeof regtest.waitForOverlay).toBe('function');
    expect(typeof regtest.createFundedRegtestWallet).toBe('function');
    expect(typeof regtest.createWallet).toBe('function');
    expect(typeof regtest.regtestAddress).toBe('function');
    expect(typeof regtest.submitToOverlay).toBe('function');
    expect(typeof regtest.broadcastSignedEnvelope).toBe('function');
    expect(typeof regtest.getRecord).toBe('function');
    expect(typeof regtest.listRecords).toBe('function');
    expect(typeof regtest.getTxHex).toBe('function');
    expect(typeof regtest.mountDevSubmitRoute).toBe('function');
    expect(typeof regtest.startRegtestEnv).toBe('function');
  });

  it('regtestAddress derives a deterministic regtest base58 address from a known pkh', () => {
    const pkh = '0'.repeat(40);
    const addr = regtest.regtestAddress(pkh);
    expect(typeof addr).toBe('string');
    expect(addr.length).toBeGreaterThan(0);
    expect(addr).toMatch(/^[mn]/);
  });
});
