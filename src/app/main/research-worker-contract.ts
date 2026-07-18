import { z } from 'zod';
import type {
  ResearchJobProgress,
  ResearchStressResult,
} from '../ipc-types';
import type { ResearchMatrixResult } from '../../core/execution';

const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
const finite = z.number().finite();
const progressSchema = z
  .object({
    completed: z.number().int().nonnegative(),
    total: z.number().int().positive(),
    percent: z.number().int().min(0).max(100),
    phase: z.enum(['queued', 'preparing', 'backtesting', 'finalizing', 'done']),
    message: z.string().min(1).max(2_000),
  })
  .strict();

const matrixResultSchema = z
  .object({
    id: z.string().min(1).max(200),
    status: z.enum(['completed', 'cancelled', 'failed']),
    manifest: z.object({ id: z.string().min(1) }).passthrough(),
    cohorts: z.array(z.unknown()).max(10_000),
    summary: z.string().max(100_000),
    evidenceOnly: z.literal(true),
    completedAt: z.number().int().nonnegative(),
  })
  .passthrough();

const stressResultSchema = z
  .object({
    cases: z.number().int().nonnegative(),
    completedCases: z.number().int().nonnegative(),
    deterministicHash: hashSchema,
    peakWallets: z.number().int().nonnegative(),
    simulatedTicks: z.number().int().nonnegative(),
    simulatedWorkerCrashes: z.number().int().nonnegative(),
    cancelled: z.boolean(),
    evidenceOnly: z.literal(true),
  })
  .strict();

const progressEnvelopeSchema = z
  .object({
    protocolVersion: z.literal(2),
    snapshotHash: hashSchema,
    type: z.literal('progress'),
    progress: progressSchema,
  })
  .strict();

const resultEnvelopeSchema = z
  .object({
    protocolVersion: z.literal(2),
    snapshotHash: hashSchema,
    type: z.literal('result'),
    result: z.union([matrixResultSchema, stressResultSchema]),
  })
  .strict();

const errorEnvelopeSchema = z
  .object({
    protocolVersion: z.literal(2),
    snapshotHash: hashSchema,
    type: z.literal('error'),
    error: z.string().min(1).max(20_000),
  })
  .strict();

const envelopeSchema = z.discriminatedUnion('type', [
  progressEnvelopeSchema,
  resultEnvelopeSchema,
  errorEnvelopeSchema,
]);

export type ResearchWorkerResult = ResearchMatrixResult | ResearchStressResult;

const matrixConfigSchema = z
  .object({
    cohort: z.enum(['long_cycle', 'portfolio', 'both']),
    rebalanceEveryDays: z.number().int().min(1).max(60),
    warmupDays: z.number().int().min(30).max(500),
    holdoutFraction: z.number().finite().min(0.1).max(0.4),
    seed: z.number().int(),
  })
  .strict();
const costProfileSchema = z
  .object({
    preset: z.enum(['conservative', 'custom']),
    makerFeeBps: finite.nonnegative(),
    takerFeeBps: finite.nonnegative(),
    spreadBps: finite.nonnegative(),
    slippageBps: finite.nonnegative(),
    minUsefulTradeUsd: finite.positive(),
    profitBufferMultiple: finite.positive(),
    preferredLiquidity: z.enum(['taker', 'maker']),
  })
  .strict();
const historicalPointSchema = z
  .object({
    assetId: z.string().min(1).max(200),
    dayS: z.number().int().nonnegative(),
    open: finite.positive().nullable(),
    high: finite.positive().nullable(),
    low: finite.positive().nullable(),
    close: finite.positive(),
    marketCapUsd: finite.nonnegative().nullable(),
    volume24hUsd: finite.nonnegative().nullable(),
    source: z.literal('coingecko'),
    fetchedAt: z.number().int().nonnegative(),
  })
  .strict();
const globalPointSchema = z
  .object({
    dayS: z.number().int().nonnegative(),
    marketCapUsd: finite.nonnegative(),
    volume24hUsd: finite.nonnegative().nullable(),
    source: z.literal('coingecko'),
    fetchedAt: z.number().int().nonnegative(),
  })
  .strict();
const stressConfigSchema = z
  .object({
    seed: z.number().int(),
    repetitions: z.number().int().min(1).max(20),
    walletCounts: z.array(z.union([z.literal(1), z.literal(3), z.literal(10)])).min(1).max(3),
    monitorTickSeconds: z
      .array(z.union([z.literal(15), z.literal(30), z.literal(60), z.literal(180)]))
      .min(1)
      .max(4),
    decisionCadenceDays: z
      .array(z.union([z.literal(1), z.literal(3), z.literal(7), z.literal(14), z.literal(30)]))
      .min(1)
      .max(5),
    strategies: z.array(z.enum(['auto', 'passive', 'signal', 'momentum', 'voltarget', 'trendvol'])),
    historyDays: z.number().int().min(240).max(10_000),
    providerDelayMs: z.number().int().min(0).max(60_000),
    simulateDatabaseContention: z.boolean(),
    simulateWorkerCrash: z.boolean(),
  })
  .strict();
const cancelBufferSchema = z.custom<SharedArrayBuffer>(
  (value) => value instanceof SharedArrayBuffer && value.byteLength === Int32Array.BYTES_PER_ELEMENT,
);

const workerDataSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('matrix'),
      snapshot: z
        .object({
          id: z.string().min(1).max(200),
          createdAt: z.number().int().nonnegative(),
          appRevision: z.string().min(1).max(200),
          config: matrixConfigSchema,
          costProfile: costProfileSchema,
          histories: z.record(z.string(), z.array(historicalPointSchema).max(100_000)),
          globalHistory: z.array(globalPointSchema).max(100_000),
          portfolioTargets: z
            .array(
              z
                .object({
                  assetId: z.string().min(1).max(200),
                  weight: finite.nonnegative(),
                })
                .strict(),
            )
            .max(10_000),
        })
        .strict(),
      cancelBuffer: cancelBufferSchema,
      protocolVersion: z.literal(2),
      snapshotHash: hashSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('stress'),
      snapshot: z
        .object({
          id: z.string().min(1).max(200),
          config: stressConfigSchema,
        })
        .strict(),
      cancelBuffer: cancelBufferSchema,
      protocolVersion: z.literal(2),
      snapshotHash: hashSchema,
    })
    .strict(),
]);

export type ResearchWorkerEnvelope =
  | {
      protocolVersion: 2;
      snapshotHash: string;
      type: 'progress';
      progress: ResearchJobProgress;
    }
  | {
      protocolVersion: 2;
      snapshotHash: string;
      type: 'result';
      result: ResearchWorkerResult;
    }
  | {
      protocolVersion: 2;
      snapshotHash: string;
      type: 'error';
      error: string;
    };

export function parseResearchWorkerEnvelope(value: unknown): ResearchWorkerEnvelope | null {
  const parsed = envelopeSchema.safeParse(value);
  return parsed.success ? (parsed.data as ResearchWorkerEnvelope) : null;
}

export function parseResearchWorkerData(value: unknown): z.infer<typeof workerDataSchema> {
  return workerDataSchema.parse(value);
}
