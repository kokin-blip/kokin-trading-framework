import { z } from 'zod';
import { IPC } from '../ipc-types';

export interface IpcContract {
  request: z.ZodType<unknown[]>;
  response: z.ZodType<unknown>;
  maxPayloadBytes: number;
  profileScope: 'active' | 'app' | 'explicit';
  sideEffects: 'none' | 'database' | 'keychain' | 'filesystem' | 'runtime';
}

function validateSafeValue(
  value: unknown,
  context: z.RefinementCtx,
  depth = 0,
  seen = new Set<object>(),
): void {
  if (depth > 30) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'IPC value is too deeply nested.' });
    return;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'IPC numbers must be finite.' });
    return;
  }
  if (typeof value === 'string' && value.length > 1_000_000) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'IPC string is too large.' });
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (seen.has(value)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'IPC values cannot be cyclic.' });
    return;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    if (value.length > 100_000) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'IPC array is too large.' });
      return;
    }
    for (const item of value) validateSafeValue(item, context, depth + 1, seen);
    seen.delete(value);
    return;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'IPC objects must be plain objects.' });
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'Unsafe IPC object key.' });
      return;
    }
    validateSafeValue(item, context, depth + 1, seen);
  }
  seen.delete(value);
}

const safeValueSchema = z.unknown().superRefine((value, context) => {
  validateSafeValue(value, context);
});
const genericRequestSchema = z.array(safeValueSchema).max(20);
const genericResponseSchema = safeValueSchema;
const idSchema = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9._:-]+$/);
const reasonSchema = z.string().trim().min(3).max(500);
const finiteNonNegative = z.number().finite().nonnegative();
const finitePositive = z.number().finite().positive();

const defaultContract = (): IpcContract => ({
  request: genericRequestSchema,
  response: genericResponseSchema,
  maxPayloadBytes: 1_000_000,
  profileScope: 'active',
  sideEffects: 'none',
});

const contracts = new Map<string, IpcContract>(
  Object.values(IPC).map((channel) => [channel, defaultContract()]),
);

function define(channel: string, contract: Partial<IpcContract> & Pick<IpcContract, 'request'>): void {
  contracts.set(channel, { ...defaultContract(), ...contract });
}

const noArgs = z.tuple([]);
const oneBoolean = z.tuple([z.boolean()]);
const oneId = z.tuple([idSchema]);

for (const channel of [
  IPC.COINBASE_STATUS,
  IPC.COINBASE_CONNECT_FILE,
  IPC.COINBASE_SYNC,
  IPC.COINBASE_IMPORT_DISCREPANCIES,
  IPC.COINBASE_DISCONNECT,
  IPC.COINGECKO_STATUS,
  IPC.COINGECKO_DISCONNECT,
  IPC.COINGECKO_RESEARCH_SYNC,
  IPC.AUTOTRADE_GET,
  IPC.AUTOTRADE_RUN,
  IPC.PROFILE_LIST,
  IPC.PROFILE_DASHBOARD,
  IPC.PROFILE_REFRESH_ALL,
  IPC.PROFILE_AUTOMATION_STATUS,
] as string[]) {
  define(channel, { request: noArgs });
}

define(IPC.COINBASE_CONNECT, {
  request: z.tuple([
    z
      .object({
        keyName: z.string().trim().min(1).max(1_000),
        privateKey: z.string().trim().min(1).max(100_000),
      })
      .strict(),
  ]),
  sideEffects: 'keychain',
  maxPayloadBytes: 150_000,
});
define(IPC.COINBASE_CONNECT_JSON, {
  request: z.tuple([z.string().min(2).max(250_000)]),
  sideEffects: 'keychain',
  maxPayloadBytes: 300_000,
});
define(IPC.COINBASE_IMPORT_RESOLVE, {
  request: z.tuple([
    z
      .object({
        jobId: idSchema,
        action: z.enum(['accept_adjustment', 'cancel']),
      })
      .strict(),
  ]),
  sideEffects: 'database',
});
define(IPC.COINGECKO_CONNECT, {
  request: z.tuple([z.string().trim().min(1).max(10_000)]),
  sideEffects: 'keychain',
});
define(IPC.AUTOTRADE_SET_MODE, {
  request: z.tuple([z.enum(['off', 'paper', 'live'])]),
  sideEffects: 'database',
});
define(IPC.AUTOTRADE_KILL, { request: oneBoolean, sideEffects: 'database' });
define(IPC.AUTOTRADE_STOP_ACKNOWLEDGE, {
  request: z.tuple([z.object({ reason: reasonSchema }).strict()]),
  sideEffects: 'database',
});
define(IPC.RESEARCH_JOB_GET, { request: oneId, profileScope: 'app' });
define(IPC.RESEARCH_JOB_CANCEL, {
  request: oneId,
  profileScope: 'app',
  sideEffects: 'runtime',
});
define(IPC.PROFILE_SWITCH, {
  request: oneId,
  profileScope: 'explicit',
  sideEffects: 'runtime',
});
define(IPC.PROFILE_DELETE_PREVIEW, {
  request: oneId,
  profileScope: 'explicit',
});
define(IPC.PROFILE_DELETE, {
  request: oneId,
  profileScope: 'explicit',
  sideEffects: 'filesystem',
});
define(IPC.PROFILE_CREATE, {
  request: z.tuple([
    z
      .object({
        name: z.string().trim().min(1).max(80),
        color: z.string().max(32).optional(),
        icon: z.enum(['wallet', 'star', 'shield', 'rocket', 'leaf', 'diamond']).optional(),
      })
      .strict(),
  ]),
  sideEffects: 'filesystem',
});
define(IPC.PROFILE_UPDATE, {
  request: z.tuple([
    z
      .object({
        id: idSchema,
        name: z.string().trim().min(1).max(80).optional(),
        color: z.string().max(32).optional(),
        icon: z.enum(['wallet', 'star', 'shield', 'rocket', 'leaf', 'diamond']).optional(),
      })
      .strict(),
  ]),
  profileScope: 'explicit',
  sideEffects: 'database',
});
define(IPC.LOT_REMOVE, { request: oneId, sideEffects: 'database' });
define(IPC.ASSET_REMOVE, { request: oneId, sideEffects: 'database' });
define(IPC.DELETE_DISPOSAL, { request: oneId, sideEffects: 'database' });
define(IPC.PAPER_MONITOR_SET, { request: oneBoolean, sideEffects: 'database' });
define(IPC.DCA_PLAN, {
  request: z.tuple([idSchema, finitePositive.max(1_000_000_000), finitePositive.int().max(365)]),
});
define(IPC.TAX_PREVIEW, {
  request: z.tuple([idSchema, finitePositive, finiteNonNegative]),
});

export function getIpcContract(channel: string): IpcContract {
  const contract = contracts.get(channel);
  if (!contract) throw new Error(`IPC channel ${channel} has no registered contract.`);
  return contract;
}

export function registeredIpcContractCount(): number {
  return contracts.size;
}
