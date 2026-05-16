import { RPCProvider } from 'runar-sdk';

export interface RegtestProviderOpts {
  rpcUrl?: string;
  rpcUser?: string;
  rpcPass?: string;
  /** Auto-mine a block after every broadcast. Defaults to true. */
  autoMine?: boolean;
}

function envDefaults() {
  return {
    rpcUrl: process.env.RPC_URL ?? 'http://localhost:18332',
    rpcUser: process.env.RPC_USER ?? 'bitcoin',
    rpcPass: process.env.RPC_PASS ?? 'bitcoin',
  };
}

export function createRegtestProvider(opts: RegtestProviderOpts = {}): RPCProvider {
  const env = envDefaults();
  return new RPCProvider(
    opts.rpcUrl ?? env.rpcUrl,
    opts.rpcUser ?? env.rpcUser,
    opts.rpcPass ?? env.rpcPass,
    { autoMine: opts.autoMine ?? true, network: 'testnet' },
  );
}

export async function rpcCall(
  method: string,
  params: unknown[] = [],
  opts: RegtestProviderOpts = {},
): Promise<unknown> {
  const env = envDefaults();
  const url = opts.rpcUrl ?? env.rpcUrl;
  const user = opts.rpcUser ?? env.rpcUser;
  const pass = opts.rpcPass ?? env.rpcPass;
  const auth = Buffer.from(`${user}:${pass}`).toString('base64');
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
    body: JSON.stringify({ jsonrpc: '1.0', id: 'runar', method, params }),
    signal: AbortSignal.timeout(600_000),
  });
  const json = (await resp.json()) as { result: unknown; error: { message?: string } | null };
  if (json.error) {
    throw new Error(`RPC ${method}: ${json.error.message ?? JSON.stringify(json.error)}`);
  }
  return json.result;
}

export async function mineBlocks(blocks: number, opts: RegtestProviderOpts = {}): Promise<void> {
  await rpcCall('generate', [blocks], opts);
}

export async function getBlockCount(opts: RegtestProviderOpts = {}): Promise<number> {
  return (await rpcCall('getblockcount', [], opts)) as number;
}

export async function isNodeAvailable(opts: RegtestProviderOpts = {}): Promise<boolean> {
  try {
    await getBlockCount(opts);
    return true;
  } catch {
    return false;
  }
}

export async function sendToAddress(
  address: string,
  amount: number,
  opts: RegtestProviderOpts = {},
): Promise<string> {
  return (await rpcCall('sendtoaddress', [address, amount], opts)) as string;
}

export async function fundAddress(
  address: string,
  btcAmount: number,
  opts: RegtestProviderOpts = {},
): Promise<void> {
  await rpcCall('importaddress', [address, '', false], opts);
  await sendToAddress(address, btcAmount, opts);
  await mineBlocks(1, opts);
}

/**
 * Poll the overlay's `/stats` endpoint until it responds OK or the timeout
 * fires. Useful when bootstrapping an in-process regtest overlay in tests.
 */
export async function waitForOverlay(
  overlayUrl: string,
  timeoutMs = 10_000,
  intervalMs = 200,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`${overlayUrl}/stats`);
      if (resp.ok) return;
      lastErr = new Error(`HTTP ${resp.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(
    `waitForOverlay: ${overlayUrl} not reachable within ${timeoutMs}ms (last: ${
      lastErr instanceof Error ? lastErr.message : String(lastErr)
    })`,
  );
}
