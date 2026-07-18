import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPrivateKey, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import {
  buildCoinbaseJwt,
  createCoinbaseSignedFetch,
  fetchCoinbaseClockOffset,
  MAX_COINBASE_KEY_FILE_BYTES,
  parseCoinbaseKeyFileJson,
  validateCoinbaseCredentials,
} from '../src/core/market/coinbase-auth';
import type { HttpClient } from '../src/core/http';

// Contract pinned to coinbase-advanced-py jwt_generator.py at
// 54fb8ed3cd32b49760cbe88d116aad9a13068ef2 (v1.8.4).
const NOW = 1_700_000_000_000;
const PATH = '/api/v3/brokerage/accounts';
const KEY_NAME = 'organizations/example/apiKeys/key-id';

function decode(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<string, unknown>;
}

function deterministicEd25519Key(): {
  publicKey: ReturnType<typeof createPublicKey>;
  secret32: Buffer;
} {
  const seed = Buffer.alloc(32, 0xff);
  const prefix = Buffer.from('302e020100300506032b657004220420', 'hex');
  const privateKey = createPrivateKey({
    key: Buffer.concat([prefix, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  const publicKey = createPublicKey(privateKey);
  return { publicKey, secret32: seed };
}

afterEach(() => vi.unstubAllGlobals());

describe('Coinbase Advanced Trade JWT conformance', () => {
  it('matches the official claim/header shape and verifies ES256', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pem = privateKey.export({ format: 'pem', type: 'pkcs8' }) as string;
    const jwt = buildCoinbaseJwt(
      { keyName: KEY_NAME, privateKey: pem },
      'GET',
      PATH,
      NOW,
      'fixture',
    );
    const [h, p, s] = jwt.split('.');
    expect(decode(h!)).toEqual({ alg: 'ES256', typ: 'JWT', kid: KEY_NAME, nonce: 'fixture' });
    expect(decode(p!)).toEqual({
      sub: KEY_NAME,
      iss: 'cdp',
      nbf: Math.floor(NOW / 1000),
      exp: Math.floor(NOW / 1000) + 120,
      uri: `GET api.coinbase.com${PATH}`,
    });
    expect(decode(p!)).not.toHaveProperty('aud');
    expect(
      verify(
        'SHA256',
        Buffer.from(`${h}.${p}`),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(s!, 'base64url'),
      ),
    ).toBe(true);
  });

  it('verifies EdDSA for raw Ed25519 and PKCS8 PEM', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const pkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' }) as Buffer;
    const seed = pkcs8.subarray(-32).toString('base64url');
    const pem = privateKey.export({ format: 'pem', type: 'pkcs8' }) as string;
    for (const privateKeyValue of [seed, pem]) {
      const jwt = buildCoinbaseJwt(
        { keyName: KEY_NAME, privateKey: privateKeyValue },
        'GET',
        PATH,
        NOW,
        'fixture',
      );
      const [h, p, s] = jwt.split('.');
      expect(decode(h!).alg).toBe('EdDSA');
      expect(verify(null, Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s!, 'base64url'))).toBe(
        true,
      );
    }
  });

  it('excludes the query string and creates a fresh nonce per request', async () => {
    const { secret32 } = deterministicEd25519Key();
    const authorizations: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        authorizations.push((init?.headers as Record<string, string>).Authorization!);
        return { ok: true, status: 200 };
      }),
    );
    const signedFetch = createCoinbaseSignedFetch(
      { keyName: KEY_NAME, privateKey: secret32.toString('base64') },
      () => NOW,
    );
    await signedFetch(`https://api.coinbase.com${PATH}?limit=1`);
    await signedFetch(`https://api.coinbase.com${PATH}?limit=250`);
    const tokens = authorizations.map((value) => value.slice('Bearer '.length));
    expect(decode(tokens[0]!.split('.')[1]!).uri).toBe(`GET api.coinbase.com${PATH}`);
    expect(decode(tokens[0]!.split('.')[0]!).nonce).not.toBe(
      decode(tokens[1]!.split('.')[0]!).nonce,
    );
  });
});

describe('Coinbase private-key parser', () => {
  it('normalizes quoted escaped P-256 SEC1 PEM', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pem = (privateKey.export({ format: 'pem', type: 'sec1' }) as string).trim();
    expect(
      validateCoinbaseCredentials({
        keyName: `"${KEY_NAME}"`,
        privateKey: `"${pem.replace(/\n/g, '\\n')}"`,
      }),
    ).toEqual({
      ok: true,
      credentials: { keyName: KEY_NAME, privateKey: pem },
      algorithm: 'ES256',
      keyFormat: 'ecdsa-sec1-pem',
    });
  });

  it.each([false, true])('accepts 32-byte standard base64 (unpadded=%s)', (unpadded) => {
    const { secret32 } = deterministicEd25519Key();
    const canonical = secret32.toString('base64');
    const supplied = unpadded ? canonical.replace(/=+$/, '') : canonical;
    expect(validateCoinbaseCredentials({ keyName: KEY_NAME, privateKey: supplied })).toEqual({
      ok: true,
      credentials: { keyName: KEY_NAME, privateKey: canonical },
      algorithm: 'EdDSA',
      keyFormat: 'ed25519-raw-32',
    });
  });

  it.each([
    ['standard padded', (raw: Buffer) => raw.toString('base64')],
    ['standard unpadded', (raw: Buffer) => raw.toString('base64').replace(/=+$/, '')],
    ['base64url padded', (raw: Buffer) => `${raw.toString('base64url')}==`],
    ['base64url unpadded', (raw: Buffer) => raw.toString('base64url')],
  ])('accepts an arbitrary 64-byte Coinbase secret as %s', (_label, encode) => {
    const { publicKey, secret32 } = deterministicEd25519Key();
    const secret64 = Buffer.concat([secret32, Buffer.alloc(32, 0x42)]);
    const supplied = encode(secret64);
    const parsed = validateCoinbaseCredentials({ keyName: KEY_NAME, privateKey: supplied });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.credentials.privateKey).toBe(secret64.toString('base64'));
      expect(parsed.keyFormat).toBe('ed25519-raw-64');

      const jwt = buildCoinbaseJwt(parsed.credentials, 'GET', PATH, NOW, 'fixture');
      const [header, payload, signature] = jwt.split('.');
      expect(
        verify(
          null,
          Buffer.from(`${header}.${payload}`),
          publicKey,
          Buffer.from(signature!, 'base64url'),
        ),
      ).toBe(true);
    }
  });

  it('recognizes Ed25519 PKCS8 and ECDSA PKCS8 PEM', () => {
    const ed = generateKeyPairSync('ed25519').privateKey.export({
      format: 'pem',
      type: 'pkcs8',
    }) as string;
    const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
      format: 'pem',
      type: 'pkcs8',
    }) as string;
    const edParsed = validateCoinbaseCredentials({ keyName: KEY_NAME, privateKey: ed });
    const ecParsed = validateCoinbaseCredentials({ keyName: KEY_NAME, privateKey: ec });
    expect(edParsed.ok && edParsed.keyFormat).toBe('ed25519-pkcs8-pem');
    expect(ecParsed.ok && ecParsed.keyFormat).toBe('ecdsa-pkcs8-pem');
  });

  it('preserves opaque identifiers accepted by earlier Kokin builds', () => {
    for (const keyName of ['nickname', '27fb88af-uuid', 'legacy-compatible-key-id']) {
      const result = validateCoinbaseCredentials({
        keyName,
        privateKey: Buffer.alloc(32, 7).toString('base64'),
      });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.credentials.keyName).toBe(keyName);
    }
  });

  it('rejects non-identifiers', () => {
    for (const keyName of ['', '{"name":"key"}', '-----BEGIN PRIVATE KEY-----']) {
      const result = validateCoinbaseCredentials({
        keyName,
        privateKey: Buffer.alloc(32, 7).toString('base64'),
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe('invalid_key_name');
    }
  });

  it('returns distinct secret-safe parser errors', () => {
    const malformedBase64 = validateCoinbaseCredentials({
      keyName: KEY_NAME,
      privateKey: 'not@base64',
    });
    const wrongLength = validateCoinbaseCredentials({
      keyName: KEY_NAME,
      privateKey: Buffer.alloc(16, 7).toString('base64'),
    });
    const malformedPem = validateCoinbaseCredentials({
      keyName: KEY_NAME,
      privateKey: '-----BEGIN PRIVATE KEY-----\ntruncated\n-----END PRIVATE KEY-----',
    });
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
      format: 'pem',
      type: 'pkcs8',
    }) as string;
    const unsupportedType = validateCoinbaseCredentials({ keyName: KEY_NAME, privateKey: rsa });
    const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' }).privateKey.export({
      format: 'pem',
      type: 'pkcs8',
    }) as string;
    const unsupportedCurve = validateCoinbaseCredentials({ keyName: KEY_NAME, privateKey: p384 });

    for (const [result, message] of [
      [malformedBase64, 'not valid base64'],
      [wrongLength, 'expected 32 or 64 bytes'],
      [malformedPem, 'incomplete or malformed'],
      [unsupportedType, 'type is unsupported'],
      [unsupportedCurve, 'unsupported curve'],
    ] as const) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain(message);
    }
  });

  it('never echoes malformed secret material', () => {
    const secret = '{"name":"key","privateKey":"not-a-key"}';
    const parsed = validateCoinbaseCredentials({ keyName: KEY_NAME, privateKey: secret });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).not.toContain(secret);
  });
});

describe('Coinbase downloaded key JSON', () => {
  it('extracts the official name/privateKey pair and ignores unrelated metadata', () => {
    const secret = Buffer.alloc(64, 9).toString('base64');
    expect(
      parseCoinbaseKeyFileJson(
        JSON.stringify({
          name: ` ${KEY_NAME} `,
          privateKey: ` ${secret} `,
          nickname: 'Local wallet nickname must not be used for authentication',
          algorithm: 'Ed25519',
        }),
      ),
    ).toEqual({
      ok: true,
      credentials: { keyName: KEY_NAME, privateKey: secret },
    });
  });

  it('accepts an escaped PEM privateKey from downloaded JSON', () => {
    const pem = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
      format: 'pem',
      type: 'sec1',
    }) as string;
    const parsed = parseCoinbaseKeyFileJson(JSON.stringify({ name: KEY_NAME, privateKey: pem }));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(validateCoinbaseCredentials(parsed.credentials).ok).toBe(true);
    }
  });

  it.each([
    ['', 'empty'],
    ['not json', 'not valid JSON'],
    ['[]', 'one JSON object'],
    ['{}', 'missing its name'],
    [JSON.stringify({ name: KEY_NAME }), 'missing its privateKey'],
    [JSON.stringify({ name: 7, privateKey: 'secret' }), 'missing its name'],
    [JSON.stringify({ name: KEY_NAME, privateKey: 7 }), 'missing its privateKey'],
  ])('rejects invalid key JSON without echoing it: %s', (input, message) => {
    const parsed = parseCoinbaseKeyFileJson(input);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.error).toContain(message);
      if (input) expect(parsed.error).not.toContain(input);
    }
  });

  it('rejects oversized pasted key files before parsing', () => {
    const input = 'x'.repeat(MAX_COINBASE_KEY_FILE_BYTES + 1);
    expect(parseCoinbaseKeyFileJson(input)).toEqual({
      ok: false,
      error: 'The Coinbase key file is too large.',
    });
  });

  it('turns a management-page Key ID in the privateKey slot into a safe local error', () => {
    const parsed = parseCoinbaseKeyFileJson(
      JSON.stringify({ name: KEY_NAME, privateKey: 'c06f05bd-ae54-47a9-b5e1-05c1bb47fe6b' }),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const validated = validateCoinbaseCredentials(parsed.credentials);
      expect(validated.ok).toBe(false);
      if (!validated.ok) {
        expect(validated.code).toBe('invalid_private_key');
        expect(validated.error).toContain('public Coinbase Key ID');
        expect(validated.error).not.toContain(parsed.credentials.privateKey);
      }
    }
  });
});

describe('Coinbase server time', () => {
  it('uses the local request midpoint to calculate an offset', async () => {
    const http = {
      getJson: vi.fn(async () => ({
        ok: true as const,
        status: 200,
        data: { epochMillis: '10100' },
      })),
    } as unknown as HttpClient;
    const times = [10_000, 10_040];
    const result = await fetchCoinbaseClockOffset(http, () => times.shift()!);
    expect(result).toEqual({ offsetMs: 80, httpStatus: 200, traceId: null });
  });

  it('falls back safely when public time is unavailable', async () => {
    const http = {
      getJson: vi.fn(async () => ({
        ok: false as const,
        status: 0,
        reason: 'network' as const,
        retried: 0,
      })),
    } as unknown as HttpClient;
    expect(await fetchCoinbaseClockOffset(http, () => 1)).toEqual({
      offsetMs: null,
      httpStatus: null,
      traceId: null,
    });
  });
});
