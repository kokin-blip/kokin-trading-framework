#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(new URL('..', import.meta.url).pathname);
const isWin = process.platform === 'win32';
const venvPython = isWin
  ? join(root, 'research', 'python', '.venv', 'Scripts', 'python.exe')
  : join(root, 'research', 'python', '.venv', 'bin', 'python');
const python = existsSync(venvPython) ? venvPython : process.env.PYTHON ?? (isWin ? 'py' : 'python3');
const action = process.argv[2] ?? 'run';
const input = process.env.KOKINCRYPTO_RESEARCH_INPUT ?? join(root, 'research', 'output', 'latest-input.json');
const defaultOutput = action === 'noise-audit' ? join(root, 'research', 'output', 'noise-audit.json') : join(root, 'research', 'output', 'latest-result.json');
const output = process.env.KOKINCRYPTO_RESEARCH_OUTPUT ?? defaultOutput;
const defaultReportDir = action === 'noise-audit' ? join(root, 'research', 'output', 'noise-audit-report') : join(root, 'research', 'output', 'reports');
const reportDir = process.env.KOKINCRYPTO_RESEARCH_REPORT_DIR ?? defaultReportDir;
const script = join(root, 'research', 'python', 'kokincrypto_research.py');

if (action === 'test') {
  const res = spawnSync(python, isWin && python === 'py'
    ? ['-3', '-m', 'unittest', 'discover', '-s', 'research/python/tests', '-p', 'test_*.py']
    : ['-m', 'unittest', 'discover', '-s', 'research/python/tests', '-p', 'test_*.py'], {
    stdio: 'inherit',
    cwd: root,
    shell: false,
  });
  process.exit(res.status ?? 1);
}

const args = [script, '--input', input, '--output', output];
if (action === 'report' || action === 'noise-audit') args.push('--report-dir', reportDir);
if (process.argv.length > 3) args.push(...process.argv.slice(3));

const res = spawnSync(python, isWin && python === 'py' ? ['-3', ...args] : args, {
  stdio: 'inherit',
  cwd: root,
  shell: false,
});
process.exit(res.status ?? 1);
