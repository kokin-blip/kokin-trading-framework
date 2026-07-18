/** Coinbase Advanced Trade request-bound JWT authentication. */

import {
  createPrivateKey,
  createSign,
  randomBytes,
  sign as rawSign,
  type KeyObject,
} from 'node:crypto';
import type { FetchLike, HttpClient } from '../http';

export const COINBASE_API_HOST = 'api.coinbase.com';
export const COINBASE_TIME_URL = `https://${COINBASE_API_HOST}/api/v3/brokerage/time`;

export interface CoinbaseCreds {
  keyName: string;
  privateKey: string;
}

export type CoinbaseKeyAlgorithm = 'EdDSA' | 'ES256';
export type CoinbaseKeyFormat =
  | 'ed25519-raw-32'
  | 'ed25519-raw-64'
  | 'ed25519-pkcs8-pem'
  | 'ecdsa-sec1-pem'
  | 'ecdsa-pkcs8-pem';

export interface ParsedCoinbasePrivateKey {
  key: KeyObject;
  algorithm: CoinbaseKeyAlgorithm;
  format: CoinbaseKeyFormat;
  canonical: string;
}

export type CoinbaseCredentialValidation =
  | {
      ok: true;
      credentials: CoinbaseCreds;
      algorithm: CoinbaseKeyAlgorithm;
      keyFormat: CoinbaseKeyFormat;
    }
  | { ok: false; code: 'invalid_key_name' | 'invalid_private_key'; error: string };

export interface CoinbaseClockResult {
  offsetMs: number | null;
  httpStatus: number | null;
  traceId: string | null;
}

export const MAX_COINBASE_KEY_FILE_BYTES = 64 * 1024;

export type CoinbaseKeyFileParseResult =
  | { ok: true; credentials: CoinbaseCreds }
  | { ok: false; error: string };

/** PKCS8 DER prefix for a raw 32-byte Ed25519 seed. */
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

type CoinbasePrivateKeyErrorKind =
  | 'invalid_base64'
  | 'unexpected_length'
  | 'malformed_pem'
  | 'unsupported_key_type'
  | 'unsupported_curve';

class CoinbasePrivateKeyError extends Error {
  constructor(readonly kind: CoinbasePrivateKeyErrorKind) {
    super(kind);
  }
}
function removeMatchingQuotes(value: string): string {
  const first = value.at(0);
  const last = value.at(-1);
  return value.length >= 2 && (first === '"' || first === "'") && last === first
    ? value.slice(1, -1).trim()
    : value;
}

/**
 * Coinbase's current SDK documents a full resource name, but earlier Kokin
 * builds passed the user's opaque key identifier through unchanged. Keep that
 * compatibility and let Coinbase's authenticated endpoint decide whether the
 * identifier/key pair is valid. Reject only values that clearly are not a
 * single identifier.
 */
function normalizeCoinbaseKeyName(input: string): string | null {
  const keyName = removeMatchingQuotes(input.trim());
  const hasControlCharacter = [...keyName].some((character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127;
  });
  if (
    !keyName ||
    keyName.length > 512 ||
    hasControlCharacter ||
    keyName.startsWith('{') ||
    keyName.startsWith('[') ||
    keyName.includes('-----BEGIN')
  ) {
    return null;
  }
  return keyName;
}

function normalizePrivateKeyValue(value: string): string {
  const unquoted = removeMatchingQuotes(value.trim());
  return unquoted.includes('BEGIN') || unquoted.includes('END')
    ? unquoted
        .replace(/(?:\\r\\n|\\n)/g, '\n')
        .replace(/\r\n/g, '\n')
        .trim()
    : unquoted;
}

/** Parse the `name` + `privateKey` JSON downloaded by Coinbase. */
export function parseCoinbaseKeyFileJson(input: string): CoinbaseKeyFileParseResult {
  if (!input.trim()) {
    return { ok: false, error: 'The Coinbase key file is empty.' };
  }
  if (Buffer.byteLength(input, 'utf8') > MAX_COINBASE_KEY_FILE_BYTES) {
    return { ok: false, error: 'The Coinbase key file is too large.' };
  }

  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    return { ok: false, error: 'The Coinbase key file is not valid JSON.' };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'The Coinbase key file must contain one JSON object.' };
  }

  const record = value as Record<string, unknown>;
  if (typeof record.name !== 'string' || !record.name.trim()) {
    return { ok: false, error: 'The Coinbase key file is missing its name value.' };
  }
  if (typeof record.privateKey !== 'string' || !record.privateKey.trim()) {
    return { ok: false, error: 'The Coinbase key file is missing its privateKey value.' };
  }
  return {
    ok: true,
    credentials: { keyName: record.name.trim(), privateKey: record.privateKey.trim() },
  };
}

function decodeEd25519Secret(value: string): Buffer {
  const compact = value.replace(/\s/g, '');
  const standard = compact.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(standard) || standard.length % 4 === 1) {
    throw new CoinbasePrivateKeyError('invalid_base64');
  }
  if (standard.includes('=') && standard.length % 4 !== 0) {
    throw new CoinbasePrivateKeyError('invalid_base64');
  }
  const raw = Buffer.from(standard, 'base64');
  const supplied = standard.replace(/=+$/, '');
  const canonical = raw.toString('base64').replace(/=+$/, '');
  if (supplied !== canonical) throw new CoinbasePrivateKeyError('invalid_base64');
  if (raw.length !== 32 && raw.length !== 64) {
    throw new CoinbasePrivateKeyError('unexpected_length');
  }
  return raw;
}

function ed25519KeyFromSeed(seed: Buffer): KeyObject {
  return createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
    format: 'der',
    type: 'pkcs8',
  });
}

/** Parse every private-key format accepted by the real signer. */
export function parseCoinbasePrivateKey(input: string): ParsedCoinbasePrivateKey {
  const canonical = normalizePrivateKeyValue(input);
  if (!canonical) throw new CoinbasePrivateKeyError('invalid_base64');

  if (canonical.includes('BEGIN') || canonical.includes('END')) {
    let key: KeyObject;
    try {
      key = createPrivateKey(canonical);
    } catch {
      throw new CoinbasePrivateKeyError('malformed_pem');
    }
    if (key.asymmetricKeyType === 'ed25519') {
      if (!canonical.includes('BEGIN PRIVATE KEY')) {
        throw new CoinbasePrivateKeyError('unsupported_key_type');
      }
      return { key, algorithm: 'EdDSA', format: 'ed25519-pkcs8-pem', canonical };
    }
    if (key.asymmetricKeyType !== 'ec') {
      throw new CoinbasePrivateKeyError('unsupported_key_type');
    }
    const curve = key.asymmetricKeyDetails?.namedCurve;
    if (curve !== 'prime256v1' && curve !== 'P-256') {
      throw new CoinbasePrivateKeyError('unsupported_curve');
    }
    return {
      key,
      algorithm: 'ES256',
      format: canonical.includes('BEGIN EC PRIVATE KEY') ? 'ecdsa-sec1-pem' : 'ecdsa-pkcs8-pem',
      canonical,
    };
  }

  const raw = decodeEd25519Secret(canonical);
  const key = ed25519KeyFromSeed(raw.subarray(0, 32));
  return {
    key,
    algorithm: 'EdDSA',
    format: raw.length === 32 ? 'ed25519-raw-32' : 'ed25519-raw-64',
    canonical: raw.toString('base64'),
  };
}

function privateKeyValidationMessage(error: unknown): string {
  if (!(error instanceof CoinbasePrivateKeyError)) {
    return 'Coinbase private key could not be loaded. Paste only its privateKey value.';
  }
  switch (error.kind) {
    case 'invalid_base64':
      return 'Coinbase private key is not valid base64 or base64url. Paste only its privateKey value.';
    case 'unexpected_length':
      return 'Coinbase Ed25519 private key has an unsupported decoded length; expected 32 or 64 bytes.';
    case 'malformed_pem':
      return 'Coinbase PEM private key is incomplete or malformed. Include its full BEGIN and END block.';
    case 'unsupported_key_type':
      return 'Coinbase private key type is unsupported. Use an Ed25519 key or a P-256 EC key.';
    case 'unsupported_curve':
      return 'Coinbase EC private key uses an unsupported curve. A P-256 key is required.';
  }
}

function signWithParsed(parsed: ParsedCoinbasePrivateKey, input: string): Buffer {
  return parsed.algorithm === 'ES256'
    ? createSign('SHA256').update(input).sign({ key: parsed.key, dsaEncoding: 'ieee-p1363' })
    : rawSign(null, Buffer.from(input), parsed.key);
}

/** Normalize and validate a complete Coinbase App / Advanced Trade key pair. */
export function validateCoinbaseCredentials(creds: CoinbaseCreds): CoinbaseCredentialValidation {
  const keyName = normalizeCoinbaseKeyName(creds.keyName);
  if (!keyName) {
    return {
      ok: false,
      code: 'invalid_key_name',
      error:
        'Enter the Coinbase API key identifier as one value, not the private key or an entire JSON document.',
    };
  }

  try {
    const parsed = parseCoinbasePrivateKey(creds.privateKey);
    signWithParsed(parsed, 'coinbase-credential-validation');
    return {
      ok: true,
      credentials: { keyName, privateKey: parsed.canonical },
      algorithm: parsed.algorithm,
      keyFormat: parsed.format,
    };
  } catch (error) {
    const supplied = normalizePrivateKeyValue(creds.privateKey);
    const looksLikeManagementKeyId =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(supplied);
    return {
      ok: false,
      code: 'invalid_private_key',
      error: looksLikeManagementKeyId
        ? 'That value looks like the public Coinbase Key ID, not the privateKey. Import the JSON downloaded when the key was created, or paste its separate privateKey value.'
        : privateKeyValidationMessage(error),
    };
  }
}

function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlJson(obj: unknown): string {
  return base64url(Buffer.from(JSON.stringify(obj)));
}

/** Build the exact request-bound JWT used by Coinbase's Advanced Trade SDK. */
export function buildCoinbaseJwt(
  creds: CoinbaseCreds,
  method: string,
  path: string,
  now: number,
  nonce = randomBytes(16).toString('hex'),
): string {
  const parsed = parseCoinbasePrivateKey(creds.privateKey);
  const nowSec = Math.floor(now / 1000);
  const payload = {
    sub: creds.keyName,
    iss: 'cdp',
    nbf: nowSec,
    exp: nowSec + 120,
    uri: `${method.toUpperCase()} ${COINBASE_API_HOST}${path.split('?')[0]}`,
  };
  const header = { alg: parsed.algorithm, typ: 'JWT', kid: creds.keyName, nonce };
  const signingInput = `${base64urlJson(header)}.${base64urlJson(payload)}`;
  return `${signingInput}.${base64url(signWithParsed(parsed, signingInput))}`;
}

/** Measure Coinbase clock skew using the midpoint of the local request window. */
export async function fetchCoinbaseClockOffset(
  http: HttpClient,
  now: () => number = () => Date.now(),
): Promise<CoinbaseClockResult> {
  const startedAt = now();
  const result = await http.getJson<{ epochMillis?: number; epochSeconds?: number }>(
    COINBASE_TIME_URL,
  );
  const endedAt = now();
  if (!result.ok) {
    return {
      offsetMs: null,
      httpStatus: result.status || null,
      traceId: result.traceId ?? null,
    };
  }
  const epochMillis = Number(result.data.epochMillis);
  const epochSeconds = Number(result.data.epochSeconds);
  const serverMs = Number.isFinite(epochMillis)
    ? epochMillis
    : Number.isFinite(epochSeconds)
      ? epochSeconds * 1000
      : NaN;
  return {
    offsetMs: Number.isFinite(serverMs) ? Math.round(serverMs - (startedAt + endedAt) / 2) : null,
    httpStatus: result.status,
    traceId: null,
  };
}

/** Sign each request with a fresh JWT; the request query is intentionally excluded. */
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
