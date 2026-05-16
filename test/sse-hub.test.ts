import { describe, it, expect } from 'vitest';
import { SSEHub, type SSEWritable } from '../src/sse-hub.js';

function makeRes(): SSEWritable & { messages: string[] } {
  const messages: string[] = [];
  return {
    messages,
    write(chunk: string) {
      messages.push(chunk);
      return true;
    },
  };
}

describe('SSEHub', () => {
  it('broadcasts to subscribers in the same room', () => {
    const hub = new SSEHub();
    const a = makeRes();
    const b = makeRes();
    hub.subscribe('room1', a);
    hub.subscribe('room1', b);
    hub.broadcast('room1', { x: 1 });
    expect(a.messages).toEqual(['data: {"x":1}\n\n']);
    expect(b.messages).toEqual(['data: {"x":1}\n\n']);
  });

  it('does not broadcast to other rooms', () => {
    const hub = new SSEHub();
    const a = makeRes();
    const b = makeRes();
    hub.subscribe('room1', a);
    hub.subscribe('room2', b);
    hub.broadcast('room1', { x: 1 });
    expect(a.messages).toHaveLength(1);
    expect(b.messages).toHaveLength(0);
  });

  it('caches lastState and clears it when room empties', () => {
    const hub = new SSEHub();
    const a = makeRes();
    hub.subscribe('room1', a);
    hub.broadcast('room1', { state: 'foo' });
    expect(hub.getLastState('room1')).toEqual({ state: 'foo' });
    hub.unsubscribe('room1', a);
    expect(hub.getLastState('room1')).toBeUndefined();
  });

  it('keeps lastState while at least one subscriber remains', () => {
    const hub = new SSEHub();
    const a = makeRes();
    const b = makeRes();
    hub.subscribe('room1', a);
    hub.subscribe('room1', b);
    hub.broadcast('room1', { v: 1 });
    hub.unsubscribe('room1', a);
    expect(hub.getLastState('room1')).toEqual({ v: 1 });
  });

  it('survives a write throwing on a stale subscriber', () => {
    const hub = new SSEHub();
    const a: SSEWritable = {
      write() {
        throw new Error('disconnected');
      },
    };
    const b = makeRes();
    hub.subscribe('room1', a);
    hub.subscribe('room1', b);
    expect(() => hub.broadcast('room1', { x: 1 })).not.toThrow();
    expect(b.messages).toHaveLength(1);
  });
});
