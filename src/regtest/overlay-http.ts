/**
 * HTTP helpers for talking to a running overlay during regtest tests. All
 * functions accept an explicit `overlayUrl` so tests can target arbitrary
 * instances (no env-var coupling).
 */

/** Submit a raw transaction (hex) to the overlay's `/dev/submit` debug route. */
export async function submitToOverlay(
  overlayUrl: string,
  txHex: string,
): Promise<unknown> {
  const resp = await fetch(`${overlayUrl}/dev/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex }),
  });
  const body = await resp.json();
  if (!resp.ok) {
    throw new Error(`Overlay submit failed (${resp.status}): ${JSON.stringify(body)}`);
  }
  return body;
}

/**
 * POST a signed broadcast envelope (or raw state — depends on the route's
 * `parseState`) to the overlay's broadcast route.
 */
export async function broadcastSignedEnvelope(
  overlayUrl: string,
  roomId: string,
  envelope: unknown,
  path = '/api/games/:roomId/broadcast',
): Promise<unknown> {
  const resp = await fetch(`${overlayUrl}${path.replace(':roomId', roomId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(envelope),
  });
  return resp.json();
}

/** GET a single record from the overlay (record-agnostic). */
export async function getRecord<T = unknown>(
  overlayUrl: string,
  txid: string,
  path = '/api/games',
): Promise<T | null> {
  const resp = await fetch(`${overlayUrl}${path}/${txid}`);
  if (!resp.ok) return null;
  return (await resp.json()) as T;
}

/** GET the list of records (record-agnostic). */
export async function listRecords<T = unknown>(
  overlayUrl: string,
  path = '/api/games',
): Promise<T[]> {
  const resp = await fetch(`${overlayUrl}${path}`);
  return (await resp.json()) as T[];
}

/** GET raw transaction hex via the overlay's tx-hex route. */
export async function getTxHex(
  overlayUrl: string,
  txid: string,
  path = '/api/tx',
): Promise<string | null> {
  const resp = await fetch(`${overlayUrl}${path}/${txid}/hex`);
  if (!resp.ok) return null;
  return resp.text();
}
