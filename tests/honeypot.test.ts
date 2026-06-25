import { describe, expect, it } from 'vitest';
import {
  fetchHoneypotProbe,
  checkSellPath,
  type RiskInput,
  type HoneypotProbe,
} from '../src/core/risk';
import { USDC_MINT } from '../src/core/risk';
import type { HttpClient, HttpResult } from '../src/core/http';
import type { TokenSnapshot } from '../src/core/types';

const MINT = 'TokenMint11111111111111111111111111111111111';

/** HttpClient that answers each Jupiter quote by (inputMint→outputMint) direction. */
function jupHttp(
  handler: (inputMint: string, outputMint: string) => HttpResult<unknown>,
): HttpClient {
  return {
    getJson<T>(url: string): Promise<HttpResult<T>> {
      const u = new URL(url);
      const inM = u.searchParams.get('inputMint') ?? '';
      const outM = u.searchParams.get('outputMint') ?? '';
      return Promise.resolve(handler(inM, outM) as HttpResult<T>);
    },
  };
}

const ok = (outAmount: string): HttpResult<unknown> => ({
  ok: true,
  status: 200,
  data: { outAmount, routePlan: [{ swapInfo: {} }] },
});
const notTradable: HttpResult<unknown> = { ok: false, status: 400, reason: 'http', retried: 0 };
const transient: HttpResult<unknown> = { ok: false, status: 503, reason: 'http', retried: 3 };

describe('fetchHoneypotProbe', () => {
  it('reports a clean round-trip when both legs route', async () => {
    // buy 10 USDC → 1000 tokens; sell 1000 tokens → 9.5 USDC (95% retained)
    const p = await fetchHoneypotProbe(
      jupHttp((inM) => (inM === USDC_MINT ? ok('1000') : ok('9500000'))),
      MINT,
    );
    expect(p).toMatchObject({ buyRoutable: true, sellRoutable: true, reason: 'ok' });
    expect(p?.roundTripRatio).toBeCloseTo(0.95, 5);
  });

  it('flags sell-blocked when the buy routes but the sell is not tradable', async () => {
    const p = await fetchHoneypotProbe(
      jupHttp((inM) => (inM === USDC_MINT ? ok('1000') : notTradable)),
      MINT,
    );
    expect(p).toMatchObject({ buyRoutable: true, sellRoutable: false, reason: 'sell-blocked' });
  });

  it('returns not-listed when the token has no buy route (pre-migration/unlisted)', async () => {
    const p = await fetchHoneypotProbe(
      jupHttp(() => notTradable),
      MINT,
    );
    expect(p).toMatchObject({ buyRoutable: false, reason: 'not-listed' });
  });

  it('returns null on a transient buy-side failure (never accuse on a flaky call)', async () => {
    expect(
      await fetchHoneypotProbe(
        jupHttp(() => transient),
        MINT,
      ),
    ).toBeNull();
  });

  it('marks the probe unavailable when only the sell leg is transiently down', async () => {
    const p = await fetchHoneypotProbe(
      jupHttp((inM) => (inM === USDC_MINT ? ok('1000') : transient)),
      MINT,
    );
    expect(p).toMatchObject({ buyRoutable: true, sellRoutable: null, reason: 'unavailable' });
  });
});

function input(honeypot: HoneypotProbe | null): RiskInput {
  const snapshot = { totalSupply: '1000' } as TokenSnapshot;
  return {
    snapshot,
    holders: [],
    honeypot,
    thresholds: { holderConcentrationHighPct: 35, minLiquiditySol: 5 },
    excludeAddresses: [],
  };
}

describe('checkSellPath', () => {
  it('is unknown without a probe and for not-listed/unavailable tokens', () => {
    expect(checkSellPath(input(null)).status).toBe('unknown');
    expect(
      checkSellPath(
        input({
          buyRoutable: false,
          sellRoutable: null,
          roundTripRatio: null,
          reason: 'not-listed',
        }),
      ).status,
    ).toBe('unknown');
    expect(
      checkSellPath(
        input({
          buyRoutable: true,
          sellRoutable: null,
          roundTripRatio: null,
          reason: 'unavailable',
        }),
      ).status,
    ).toBe('unknown');
  });

  it('fails a sell-blocked honeypot', () => {
    const c = checkSellPath(
      input({
        buyRoutable: true,
        sellRoutable: false,
        roundTripRatio: null,
        reason: 'sell-blocked',
      }),
    );
    expect(c.status).toBe('fail');
    expect(c.severity).toBe('critical');
    expect(c.detail).toMatch(/honeypot/i);
  });

  it('fails a punitive round-trip, warns a lossy one, passes a clean one', () => {
    const p = (ratio: number): HoneypotProbe => ({
      buyRoutable: true,
      sellRoutable: true,
      roundTripRatio: ratio,
      reason: 'ok',
    });
    expect(checkSellPath(input(p(0.3))).status).toBe('fail'); // −70% round-trip
    expect(checkSellPath(input(p(0.7))).status).toBe('warn'); // −30%
    expect(checkSellPath(input(p(0.95))).status).toBe('pass');
  });
});
