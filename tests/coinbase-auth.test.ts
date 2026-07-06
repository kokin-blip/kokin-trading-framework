import { describe, expect, it } from 'vitest';
import { generateKeyPairSync, verify } from 'node:crypto';
import { buildCoinbaseJwt } from '../src/core/market/coinbase-auth';

const NOW = 1_700_000_000_000; // fixed clock → deterministic nbf/exp
const PATH = '/api/v3/brokerage/accounts';

function decode(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<string, unknown>;
}

describe('buildCoinbaseJwt', () => {
  it('signs a verifiable ES256 JWT with the expected header + claims', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pem = privateKey.export({ format: 'pem', type: 'pkcs8' }) as string;

    const jwt = buildCoinbaseJwt({ keyName: 'org/key-1', privateKey: pem }, 'GET', PATH, NOW);
    const [h, p, s] = jwt.split('.');
    const header = decode(h!);
    const payload = decode(p!);

    expect(header.alg).toBe('ES256');
    expect(header.typ).toBe('JWT');
    expect(header.kid).toBe('org/key-1');
    expect(typeof header.nonce).toBe('string');

    expect(payload.sub).toBe('org/key-1');
    expect(payload.iss).toBe('cdp');
    expect(payload.nbf).toBe(Math.floor(NOW / 1000));
    expect(payload.exp).toBe(Math.floor(NOW / 1000) + 120);
    expect(payload.uri).toBe(`GET api.coinbase.com${PATH}`);

    const ok = verify(
      'SHA256',
      Buffer.from(`${h}.${p}`),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(s!, 'base64url'),
    );
    expect(ok).toBe(true);
  });

  it('signs a verifiable EdDSA JWT from a base64 Ed25519 secret', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const pkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' }) as Buffer;
    const seed = pkcs8.subarray(pkcs8.length - 32); // raw 32-byte Ed25519 seed
    const secret = seed.toString('base64');

    const jwt = buildCoinbaseJwt({ keyName: 'k2', privateKey: secret }, 'GET', PATH, NOW);
    const [h, p, s] = jwt.split('.');
    expect(decode(h!).alg).toBe('EdDSA');

    const ok = verify(null, Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s!, 'base64url'));
    expect(ok).toBe(true);
  });
});
