/**
 * Coinbase Advanced Trade auth — builds the short-lived JWT bearer each request
 * needs and wraps it as a {@link FetchLike} so a normal HttpClient can call the
 * authed REST API. Signing is local via `node:crypto` (no third-party service),
 * so this stays within the free/open-source path: it only ever reads the user's
 * OWN account with their OWN read-only key.
 *
 * Per Coinbase's CDP docs the JWT is:
 *   header  { alg, typ:'JWT', kid:<keyName>, nonce }
 *   claims  { sub:<keyName>, iss:'cdp', nbf, exp(+120s), uri:'METHOD host/path' }
 * signed EdDSA (Ed25519, base64 secret) for new keys, or ES256 (PEM EC) legacy.
 */

import { createPrivateKey, createSign, randomBytes, sign as rawSign } from 'node:crypto';
import type { FetchLike } from '../http';

export const COINBASE_API_HOST = 'api.coinbase.com';

export interface CoinbaseCreds {
  /** The CDP API key name/id (becomes the JWT `kid` + `sub`). */
  keyName: string;
  /** The private key: PEM (ES256) or base64 (Ed25519). */
  privateKey: string;
}

/** PKCS8 DER prefix for a raw 32-byte Ed25519 seed. */
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlJson(obj: unknown): string {
  return base64url(Buffer.from(JSON.stringify(obj)));
}

/** Sign the JWT input with the key, returning the JOSE signature bytes. */
function signInput(privateKey: string, input: string): { alg: 'ES256' | 'EdDSA'; sig: Buffer } {
  if (privateKey.includes('BEGIN')) {
    // Legacy ES256 — PEM EC key, P1363 (r||s) signature for JOSE.
    const key = createPrivateKey(privateKey);
    const sig = createSign('SHA256').update(input).sign({ key, dsaEncoding: 'ieee-p1363' });
    return { alg: 'ES256', sig };
  }
  // Ed25519 — Coinbase gives a base64 secret (32-byte seed, or 64-byte seed||pub).
  const raw = Buffer.from(privateKey, 'base64');
  const seed = raw.subarray(0, 32);
  const key = createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  return { alg: 'EdDSA', sig: rawSign(null, Buffer.from(input), key) };
}

/** Build a signed JWT for one request (`method` upper-case, `path` without query). */
export function buildCoinbaseJwt(
  creds: CoinbaseCreds,
  method: string,
  path: string,
  now: number,
): string {
  const nowSec = Math.floor(now / 1000);
  const payload = {
    sub: creds.keyName,
    iss: 'cdp',
    nbf: nowSec,
    exp: nowSec + 120,
    uri: `${method} ${COINBASE_API_HOST}${path}`,
  };
  // Header `alg` must match the signature; derive it from the key shape.
  const probe = signInput(creds.privateKey, 'probe');
  const header = { alg: probe.alg, typ: 'JWT', kid: creds.keyName, nonce: randomBytes(16).toString('hex') };
  const input = `${base64urlJson(header)}.${base64urlJson(payload)}`;
  const { sig } = signInput(creds.privateKey, input);
  return `${input}.${base64url(sig)}`;
}

/**
 * A {@link FetchLike} that signs every request with a fresh Coinbase JWT. Inject
 * into `createFullHttpClient({ fetch })` to get an authed Coinbase REST client.
 */
export function createCoinbaseSignedFetch(
  creds: CoinbaseCreds,
  now: () => number = () => Date.now(),
): FetchLike {
  return (url, init) => {
    const u = new URL(url);
    const method = (init?.method ?? 'GET').toUpperCase();
    const jwt = buildCoinbaseJwt(creds, method, u.pathname, now());
    const headers = {
      ...(init?.headers as Record<string, string> | undefined),
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
    };
    return fetch(url, { ...init, headers } as RequestInit) as ReturnType<FetchLike>;
  };
}
