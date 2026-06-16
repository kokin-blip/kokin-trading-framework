import { describe, expect, it } from 'vitest';

// Phase 0.1 acceptance: the test harness runs and a trivial test passes.
describe('smoke', () => {
  it('runs the test suite', () => {
    expect(1 + 1).toBe(2);
  });
});
