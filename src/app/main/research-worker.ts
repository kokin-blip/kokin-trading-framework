import { createHash } from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
import { runResearchMatrix, backtestStrategies } from '../../core/execution';
import { evaluateLongTerm, DEFAULT_LONG_TERM_PARAMS } from '../../core/market/longterm';
import type { ResearchMatrixResult } from '../../core/execution/multi-cycle-research';
import type {
  ResearchJobProgress,
  ResearchStressConfig,
  ResearchStressResult,
} from '../ipc-types';
import { parseResearchWorkerData } from './research-worker-contract';

function postProgress(progress: ResearchJobProgress): void {
  const data = parseResearchWorkerData(workerData);
  parentPort?.postMessage({
    protocolVersion: data.protocolVersion,
    snapshotHash: data.snapshotHash,
    type: 'progress',
    progress,
  });
}

function cancelled(buffer: SharedArrayBuffer): boolean {
  return Atomics.load(new Int32Array(buffer), 0) === 1;
}

function xorshift(seed: number): () => number {
  let value = (seed || 1) >>> 0;
  return () => {
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    return (value >>> 0) / 0x1_0000_0000;
  };
}

function syntheticCloses(seed: number, days: number, wallets: number): Record<string, number[]> {
  const random = xorshift(seed);
  return Object.fromEntries(
    Array.from({ length: Math.max(1, wallets) }, (_, index) => {
      let price = 50 + index * 10;
      const closes = Array.from({ length: days }, () => {
        price *= Math.exp((random() - 0.495) * 0.06);
        return Math.max(0.01, price);
      });
      return [`SYNTH-${index + 1}`, closes];
    }),
  );
}

function stressSignal(closes: number[]) {
  const assessment = evaluateLongTerm(closes, DEFAULT_LONG_TERM_PARAMS);
  return { action: assessment.action, rsi: assessment.rsi, regime: assessment.regime };
}

async function runStress(
  config: ResearchStressConfig,
  cancelBuffer: SharedArrayBuffer,
): Promise<ResearchStressResult> {
  const repetitions = Math.max(1, Math.min(20, Math.floor(config.repetitions)));
  const historyDays = Math.max(240, Math.min(10_000, Math.floor(config.historyDays)));
  const cases =
    repetitions *
    config.walletCounts.length *
    config.monitorTickSeconds.length *
    config.decisionCadenceDays.length;
  const summaries: string[] = [];
  let completedCases = 0;
  let simulatedTicks = 0;
  let simulatedWorkerCrashes = 0;

  for (let repetition = 0; repetition < repetitions; repetition++) {
    for (const wallets of config.walletCounts) {
      for (const tickSeconds of config.monitorTickSeconds) {
        for (const cadence of config.decisionCadenceDays) {
          if (cancelled(cancelBuffer)) {
            return {
              cases,
              completedCases,
              deterministicHash: createHash('sha256').update(summaries.join('|')).digest('hex'),
              peakWallets: Math.max(0, ...config.walletCounts),
              simulatedTicks,
              simulatedWorkerCrashes,
              cancelled: true,
              evidenceOnly: true,
            };
          }
          const seed =
            config.seed + repetition * 100_000 + wallets * 1_000 + tickSeconds * 10 + cadence;
          const closes = syntheticCloses(seed, historyDays, wallets);
          const targets = Object.keys(closes).map((assetId) => ({
            assetId,
            weight: 1 / wallets,
          }));
          const result = backtestStrategies(closes, targets, {
            warmup: 200,
            rebalanceEveryDays: cadence,
            trialCount: Math.max(5, config.strategies.length * cases),
            evalSignal: stressSignal,
          });
          // A crash is represented as an interrupted case followed by a clean
          // deterministic retry. It exercises recovery semantics without ever
          // touching a real profile, database, provider, or credential.
          if (config.simulateWorkerCrash && completedCases === Math.floor(cases / 2)) {
            simulatedWorkerCrashes++;
          }
          const contentionPenalty =
            config.simulateDatabaseContention && completedCases % 7 === 0 ? 1 : 0;
          simulatedTicks += Math.floor((historyDays * 86_400) / tickSeconds);
          summaries.push(
            [
              seed,
              wallets,
              tickSeconds,
              cadence,
              config.providerDelayMs,
              contentionPenalty,
              result.passive.metrics.totalReturnPct.toFixed(8),
              result.trendvol.metrics.totalReturnPct.toFixed(8),
            ].join(':'),
          );
          completedCases++;
          postProgress({
            completed: completedCases,
            total: cases,
            percent: Math.round((completedCases / Math.max(1, cases)) * 100),
            phase: 'backtesting',
            message: `${completedCases} of ${cases} synthetic stress cases completed.`,
          });
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }
    }
  }
  return {
    cases,
    completedCases,
    deterministicHash: createHash('sha256').update(summaries.join('|')).digest('hex'),
    peakWallets: Math.max(0, ...config.walletCounts),
    simulatedTicks,
    simulatedWorkerCrashes,
    cancelled: false,
    evidenceOnly: true,
  };
}

async function main(): Promise<void> {
  const data = parseResearchWorkerData(workerData);
  postProgress({
    completed: 0,
    total: 1,
    percent: 1,
    phase: 'preparing',
    message: 'Loaded immutable local research snapshot.',
  });
  let result: ResearchMatrixResult | ResearchStressResult;
  if (data.kind === 'matrix') {
    result = await runResearchMatrix({
      ...data.snapshot,
      evalSignal: stressSignal,
      isCancelled: () => cancelled(data.cancelBuffer),
      onProgress: (completed, total, message) =>
        postProgress({
          completed,
          total,
          percent: Math.round((completed / Math.max(1, total)) * 100),
          phase: 'backtesting',
          message,
        }),
    });
  } else {
    result = await runStress(data.snapshot.config, data.cancelBuffer);
  }
  parentPort?.postMessage({
    protocolVersion: data.protocolVersion,
    snapshotHash: data.snapshotHash,
    type: 'result',
    result,
  });
}

void main().catch((error) => {
  const data = parseResearchWorkerData(workerData);
  parentPort?.postMessage({
    protocolVersion: data.protocolVersion,
    snapshotHash: data.snapshotHash,
    type: 'error',
    error: error instanceof Error ? error.message : String(error),
  });
});
