import { describe, it, expect } from 'vitest';
import { canonicalJson } from '../src/envelope.js';

describe('canonicalJson', () => {
  it('is insertion-order independent for top-level keys', () => {
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  it('is insertion-order independent for nested objects', () => {
    const left = { outer: { z: 1, a: 2 }, top: 3 };
    const right = { top: 3, outer: { a: 2, z: 1 } };
    expect(canonicalJson(left)).toBe(canonicalJson(right));
  });

  it('preserves array order', () => {
    expect(canonicalJson([3, 1, 2])).toBe('[3,1,2]');
  });

  it('handles null', () => {
    expect(canonicalJson(null)).toBe('null');
  });

  it('handles primitives', () => {
    expect(canonicalJson(42)).toBe('42');
    expect(canonicalJson('hi')).toBe('"hi"');
    expect(canonicalJson(true)).toBe('true');
  });

  it('handles deeply nested mix of arrays and objects', () => {
    const v = { x: [{ b: 2, a: 1 }, { d: 4, c: 3 }] };
    expect(canonicalJson(v)).toBe('{"x":[{"a":1,"b":2},{"c":3,"d":4}]}');
  });

  it('emits empty object and empty array correctly', () => {
    expect(canonicalJson({})).toBe('{}');
    expect(canonicalJson([])).toBe('[]');
  });
});
