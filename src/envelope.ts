import { Hash, Utils, PublicKey, Signature } from '@bsv/sdk';

/** Deterministic JSON: objects serialized with keys in sorted order, recursively. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return (
    '{' +
    keys
      .map(
        (k) =>
          JSON.stringify(k) + ':' + canonicalJson((value as Record<string, unknown>)[k]),
      )
      .join(',') +
    '}'
  );
}

export interface SignedEnvelope {
  payload: string;
  sig: string;
  pubkey: string;
  nonce: number;
  expiresAt: number;
}

export interface EnvelopeSigner {
  signHash(digest: number[]): Promise<string>;
  getPublicKey(): Promise<string>;
}

export interface SignEnvelopeOpts {
  data: Record<string, unknown>;
  signer: EnvelopeSigner;
  ttlMs?: number;
}

export async function signEnvelope(opts: SignEnvelopeOpts): Promise<SignedEnvelope> {
  const ttlMs = opts.ttlMs ?? 30_000;
  const nonce = Date.now();
  const expiresAt = nonce + ttlMs;
  const payload = canonicalJson({ ...opts.data, nonce, expiresAt });
  const digest = Hash.sha256(Utils.toArray(payload, 'utf8'));
  const [sig, pubkey] = await Promise.all([
    opts.signer.signHash(digest),
    opts.signer.getPublicKey(),
  ]);
  return { payload, sig, pubkey, nonce, expiresAt };
}

export type VerifyEnvelopeReason =
  | 'missing-fields'
  | 'expired'
  | 'bad-json'
  | 'bad-sig'
  | 'pubkey-not-allowed'
  | 'envelope-mismatch';

export interface VerifyEnvelopeOpts {
  envelope: unknown;
  expectedKeys?: string[];
  clockSkewMs?: number;
}

export type VerifyEnvelopeResult =
  | { ok: true; data: Record<string, unknown>; pubkey: string }
  | { ok: false; reason: VerifyEnvelopeReason; data?: Record<string, unknown> };

export function verifyEnvelope(opts: VerifyEnvelopeOpts): VerifyEnvelopeResult {
  const env = opts.envelope as Partial<SignedEnvelope> | null | undefined;
  const clockSkewMs = opts.clockSkewMs ?? 5_000;

  if (
    !env ||
    typeof env.payload !== 'string' ||
    typeof env.sig !== 'string' ||
    typeof env.pubkey !== 'string' ||
    typeof env.nonce !== 'number' ||
    typeof env.expiresAt !== 'number'
  ) {
    return { ok: false, reason: 'missing-fields' };
  }

  if (env.expiresAt < Date.now() - clockSkewMs) {
    return { ok: false, reason: 'expired' };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(env.payload);
  } catch {
    return { ok: false, reason: 'bad-json' };
  }

  if (parsed.nonce !== env.nonce || parsed.expiresAt !== env.expiresAt) {
    return { ok: false, reason: 'envelope-mismatch', data: parsed };
  }

  let verified = false;
  try {
    const pub = PublicKey.fromString(env.pubkey);
    const signature = Signature.fromDER(env.sig, 'hex');
    verified = pub.verify(env.payload, signature);
  } catch {
    verified = false;
  }
  if (!verified) return { ok: false, reason: 'bad-sig', data: parsed };

  if (opts.expectedKeys && !opts.expectedKeys.includes(env.pubkey)) {
    return { ok: false, reason: 'pubkey-not-allowed', data: parsed };
  }

  return { ok: true, data: parsed, pubkey: env.pubkey };
}
