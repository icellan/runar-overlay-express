import { describe, it, expect } from 'vitest';
import { PrivateKey, Hash, Utils, BigNumber, ECDSA } from '@bsv/sdk';
import {
  signEnvelope,
  verifyEnvelope,
  canonicalJson,
  type SignedEnvelope,
} from '../src/envelope.js';

// Test signer that signs the digest directly via low-level ECDSA — matches
// what BRC-100 wallets do (sign over hashToDirectlySign without rehashing).
function makeSigner(priv: PrivateKey) {
  return {
    async signHash(digest: number[]) {
      const msg = new BigNumber(digest);
      const sig = ECDSA.sign(msg, priv, true);
      return sig.toDER('hex') as string;
    },
    async getPublicKey() {
      return priv.toPublicKey().toString();
    },
  };
}

describe('signEnvelope + verifyEnvelope round-trip', () => {
  it('verifies a freshly signed envelope', async () => {
    const priv = PrivateKey.fromRandom();
    const env = await signEnvelope({
      data: { hello: 'world', n: 42 },
      signer: makeSigner(priv),
    });
    const r = verifyEnvelope({ envelope: env });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.hello).toBe('world');
      expect(r.data.n).toBe(42);
      expect(r.pubkey).toBe(priv.toPublicKey().toString());
    }
  });

  it('returns missing-fields when payload is not an object', () => {
    const r = verifyEnvelope({ envelope: null });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('missing-fields');
  });

  it('returns missing-fields when a required field is wrong type', () => {
    const bad = {
      payload: 'x',
      sig: 'y',
      pubkey: 'z',
      nonce: 'not-a-number',
      expiresAt: 1,
    };
    const r = verifyEnvelope({ envelope: bad });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('missing-fields');
  });

  it('returns expired when expiresAt is in the past beyond clock skew', async () => {
    const priv = PrivateKey.fromRandom();
    const env = await signEnvelope({
      data: { x: 1 },
      signer: makeSigner(priv),
      ttlMs: -60_000,
    });
    const r = verifyEnvelope({ envelope: env });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('expired');
  });

  it('returns bad-json when payload does not parse', async () => {
    const priv = PrivateKey.fromRandom();
    const env = await signEnvelope({
      data: { x: 1 },
      signer: makeSigner(priv),
    });
    const broken: SignedEnvelope = { ...env, payload: '{not-json' };
    const r = verifyEnvelope({ envelope: broken });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('bad-json');
  });

  it('returns envelope-mismatch when payload nonce/expiresAt differ from envelope', async () => {
    const priv = PrivateKey.fromRandom();
    const nonce = Date.now();
    const expiresAt = nonce + 30_000;
    const payload = canonicalJson({ x: 1, nonce, expiresAt });
    const digest = Hash.sha256(Utils.toArray(payload, 'utf8'));
    const sig = priv.sign(digest).toDER('hex') as string;
    const pubkey = priv.toPublicKey().toString();
    const env: SignedEnvelope = {
      payload,
      sig,
      pubkey,
      nonce: nonce + 1,
      expiresAt,
    };
    const r = verifyEnvelope({ envelope: env });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('envelope-mismatch');
  });

  it('returns bad-sig when signature is forged', async () => {
    const priv = PrivateKey.fromRandom();
    const other = PrivateKey.fromRandom();
    const env = await signEnvelope({ data: { x: 1 }, signer: makeSigner(priv) });
    // Replace pubkey with someone else's so the sig no longer verifies.
    const tampered: SignedEnvelope = {
      ...env,
      pubkey: other.toPublicKey().toString(),
    };
    const r = verifyEnvelope({ envelope: tampered });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('bad-sig');
  });

  it('returns pubkey-not-allowed when pubkey is not in allowlist', async () => {
    const priv = PrivateKey.fromRandom();
    const env = await signEnvelope({ data: { x: 1 }, signer: makeSigner(priv) });
    const r = verifyEnvelope({
      envelope: env,
      expectedKeys: ['00'.repeat(33)],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('pubkey-not-allowed');
  });

  it('accepts when pubkey is in allowlist', async () => {
    const priv = PrivateKey.fromRandom();
    const env = await signEnvelope({ data: { x: 1 }, signer: makeSigner(priv) });
    const r = verifyEnvelope({
      envelope: env,
      expectedKeys: [priv.toPublicKey().toString()],
    });
    expect(r.ok).toBe(true);
  });
});
