import { describe, expect, it } from 'vitest';
import { createSemaphore } from '../src/core/concurrency';

describe('createSemaphore', () => {
  it('runs tasks and returns results', async () => {
    const sem = createSemaphore(2);
    const result = await sem.run(async () => 42);
    expect(result).toBe(42);
  });

  it('respects concurrency: 1 — tasks serialize', async () => {
    const sem = createSemaphore(1);
    const order: number[] = [];

    let resolveFirst!: () => void;
    const first = sem.run(
      () =>
        new Promise<void>((res) => {
          resolveFirst = res;
          order.push(1);
        }),
    );
    const second = sem.run(async () => {
      order.push(2);
    });

    // p-limit v7 starts the first task in a microtask; yield to let it begin.
    await Promise.resolve();
    await Promise.resolve();

    // First task is active; second is pending.
    expect(sem.active()).toBeGreaterThanOrEqual(1);
    expect(typeof resolveFirst).toBe('function');

    resolveFirst();
    await first;
    await second;

    // Tasks ran in order.
    expect(order).toEqual([1, 2]);
  });

  it('allows concurrency: 2 to overlap', async () => {
    const sem = createSemaphore(2);
    let concurrentCount = 0;
    let maxConcurrent = 0;

    const task = () =>
      new Promise<void>((resolve) => {
        concurrentCount++;
        maxConcurrent = Math.max(maxConcurrent, concurrentCount);
        setImmediate(() => {
          concurrentCount--;
          resolve();
        });
      });

    await Promise.all([sem.run(task), sem.run(task), sem.run(task)]);
    expect(maxConcurrent).toBe(2);
  });

  it('active() and pending() reflect live counts', async () => {
    const sem = createSemaphore(1);

    let resolveA!: () => void;
    const taskA = sem.run(() => new Promise<void>((r) => { resolveA = r; }));

    // B is queued behind A
    let resolveB!: () => void;
    const taskB = sem.run(() => new Promise<void>((r) => { resolveB = r; }));

    await Promise.resolve(); // let the event loop process

    expect(sem.active()).toBeGreaterThanOrEqual(1);
    expect(sem.pending()).toBeGreaterThanOrEqual(1);

    resolveA();
    await taskA;
    resolveB();
    await taskB;
  });
});
