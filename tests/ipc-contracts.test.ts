import { describe, expect, it } from 'vitest';
import { IPC } from '../src/app/ipc-types';
import {
  getIpcContract,
  registeredIpcContractCount,
} from '../src/app/main/ipc-contracts';

describe('IPC contracts', () => {
  it('registers every exposed channel', () => {
    expect(registeredIpcContractCount()).toBe(Object.values(IPC).length);
    for (const channel of Object.values(IPC)) {
      expect(() => getIpcContract(channel)).not.toThrow();
    }
  });

  it('rejects unknown sensitive fields and unsafe numeric values', () => {
    expect(
      getIpcContract(IPC.COINBASE_CONNECT).request.safeParse([
        { keyName: 'name', privateKey: 'secret', unexpected: true },
      ]).success,
    ).toBe(false);
    expect(
      getIpcContract(IPC.DCA_PLAN).request.safeParse(['bitcoin', Number.NaN, 7]).success,
    ).toBe(false);
    expect(
      getIpcContract(IPC.AUTOTRADE_STOP_ACKNOWLEDGE).request.safeParse([
        { reason: '  ' },
      ]).success,
    ).toBe(false);
  });

  it('accepts repeated plain-object references but rejects actual cycles', () => {
    const shared = { assetId: 'BTC' };
    expect(
      getIpcContract(IPC.ALLOCATION_VIEW).response.safeParse({
        actual: [shared],
        targets: [shared],
      }).success,
    ).toBe(true);
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(getIpcContract(IPC.ALLOCATION_VIEW).response.safeParse(cyclic).success).toBe(false);
  });
});
