import { PrivateKey } from '@bsv/sdk';
import { LocalSigner, ExternalSigner, type RPCProvider } from 'runar-sdk';
import type { Signer } from 'runar-sdk';
import { createHash } from 'crypto';
import { fundAddress, rpcCall, type RegtestProviderOpts } from './node.js';

export interface TestWallet {
  privKeyHex: string;
  pubKeyHex: string;
  pubKeyHash: string;
  address: string;
  signer: Signer;
}

export function createWallet(): { privKeyHex: string; pubKeyHex: string; pubKeyHash: string } {
  const privKey = PrivateKey.fromRandom();
  const pubKey = privKey.toPublicKey();
  const pubKeyDer = pubKey.toDER('hex') as string;

  const sha = createHash('sha256').update(Buffer.from(pubKeyDer, 'hex')).digest();
  const hash160 = createHash('ripemd160').update(sha).digest('hex');

  return {
    privKeyHex: privKey.toHex(),
    pubKeyHex: pubKeyDer,
    pubKeyHash: hash160,
  };
}

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58Encode(buffer: Buffer): string {
  let num = BigInt('0x' + buffer.toString('hex'));
  let result = '';
  while (num > 0n) {
    const [div, mod] = [num / 58n, num % 58n];
    result = BASE58_ALPHABET[Number(mod)] + result;
    num = div;
  }
  for (const byte of buffer) {
    if (byte === 0) result = '1' + result;
    else break;
  }
  return result;
}

/**
 * Derive a regtest address from a pubkey hash. Regtest uses version byte 0x6f.
 */
export function regtestAddress(pubKeyHash: string): string {
  const versionByte = Buffer.from([0x6f]);
  const payload = Buffer.concat([versionByte, Buffer.from(pubKeyHash, 'hex')]);
  const hash1 = createHash('sha256').update(payload).digest();
  const hash2 = createHash('sha256').update(hash1).digest();
  const checksum = hash2.subarray(0, 4);
  const full = Buffer.concat([payload, checksum]);
  return base58Encode(full);
}

export interface CreateFundedWalletOpts extends RegtestProviderOpts {
  btcAmount?: number;
}

/**
 * Generate a random key, fund the derived regtest address via the node's
 * wallet, and wrap it in an `ExternalSigner` backed by a `LocalSigner`.
 */
export async function createFundedRegtestWallet(
  _provider: RPCProvider,
  opts: CreateFundedWalletOpts = {},
): Promise<TestWallet> {
  const { privKeyHex, pubKeyHex, pubKeyHash } = createWallet();
  const address = regtestAddress(pubKeyHash);

  await rpcCall('importaddress', [address, '', false], opts);
  await fundAddress(address, opts.btcAmount ?? 1.0, opts);

  const localSigner = new LocalSigner(privKeyHex);

  const signer = new ExternalSigner(
    pubKeyHex,
    address,
    async (
      txHex: string,
      inputIndex: number,
      subscript: string,
      satoshis: number,
      sigHashType?: number,
    ) => {
      return localSigner.sign(txHex, inputIndex, subscript, satoshis, sigHashType ?? 0x41);
    },
  );

  return { privKeyHex, pubKeyHex, pubKeyHash, address, signer };
}
