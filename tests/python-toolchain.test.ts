import { describe, expect, it } from 'vitest';
import {
  pythonResearchAvailable,
  sanitizePythonResearchResult,
  type PythonResearchDataset,
} from '../src/core/research/python-toolchain';
import { DEFAULT_VENUE_COST_PROFILE } from '../src/core/execution';

describe('python research toolchain contract', () => {
  it('is available only for the Lab build', () => {
    expect(pythonResearchAvailable('lab')).toBe(true);
    expect(pythonResearchAvailable('stable')).toBe(false);
  });

  it('coerces imported Python results to evidence-only output', () => {
    const result = sanitizePythonResearchResult({
      schemaVersion: 1,
      generatedAt: 123,
      evidenceOnly: false,
      mutates: {
        liveExecution: true,
        realReadiness: true,
        controllerGuardrails: true,
        workerProposals: true,
      },
      analyses: { volFilter: { verdict: 'warning' } },
      recommendations: ['Keep passive.'],
      report: { htmlPath: '/tmp/report.html', figures: ['/tmp/a.png'] },
    });

    expect(result.evidenceOnly).toBe(true);
    expect(result.mutates.liveExecution).toBe(false);
    expect(result.mutates.realReadiness).toBe(false);
    expect(result.mutates.controllerGuardrails).toBe(false);
    expect(result.mutates.workerProposals).toBe(false);
    expect(result.analyses).toHaveProperty('volFilter');
  });

  it('dataset contract explicitly excludes secrets', () => {
    const dataset: PythonResearchDataset = {
      schemaVersion: 1,
      exportedAt: 123,
      source: {
        buildChannel: 'lab',
        dbPath: '/tmp/kokincrypto-lab.db',
        dataSource: 'local_lab_db',
        secretsIncluded: false,
      },
      assets: [],
      dailyCloses: {},
      timeframes: { available: ['1d'], preferred: ['15m', '1h', '4h', '1d'], strategyTimeframe: '1d', tags: [] },
      ohlcByTimeframe: { '1d': {} },
      baseMix: [],
      costProfile: DEFAULT_VENUE_COST_PROFILE,
      simulationSettings: { warmup: 200, rebalanceEveryDays: 7, accountSizesUsd: [100, 250, 500, 1000] },
      strategyMetrics: null,
      researchInbox: null,
      workerState: { proposals: [], runs: [] },
    };

    expect(dataset.source.secretsIncluded).toBe(false);
    expect(JSON.stringify(dataset)).not.toMatch(/coinbase-api|apiKey|api_key|accessToken|access_token|bearer/i);
  });
});
