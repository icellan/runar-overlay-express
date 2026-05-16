export interface SSEWritable {
  write(chunk: string): unknown;
}

/**
 * In-memory Server-Sent Events hub.
 * Rooms are keyed by a stable room ID (e.g. a contract instance's creation txid).
 * Broadcasts push JSON state to all connected clients in a room.
 */
export class SSEHub<R extends SSEWritable = SSEWritable> {
  private clients = new Map<string, Set<R>>();
  private lastState = new Map<string, object>();

  subscribe(roomId: string, res: R): void {
    if (!this.clients.has(roomId)) {
      this.clients.set(roomId, new Set());
    }
    this.clients.get(roomId)!.add(res);
  }

  unsubscribe(roomId: string, res: R): void {
    const room = this.clients.get(roomId);
    if (room) {
      room.delete(res);
      if (room.size === 0) {
        this.clients.delete(roomId);
        this.lastState.delete(roomId);
      }
    }
  }

  getLastState(roomId: string): object | undefined {
    return this.lastState.get(roomId);
  }

  broadcast(roomId: string, data: object): void {
    this.lastState.set(roomId, data);
    const room = this.clients.get(roomId);
    if (!room) return;
    const msg = `data: ${JSON.stringify(data)}\n\n`;
    for (const res of room) {
      try {
        res.write(msg);
      } catch {
        // Client disconnected, will be cleaned up
      }
    }
  }
}
