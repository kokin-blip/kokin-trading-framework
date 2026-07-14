#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(new URL('..', import.meta.url).pathname);
const venv = join(root, 'research', 'python', '.venv');
const requirements = join(root, 'research', 'python', 'requirements.txt');
const isWin = process.platform === 'win32';
const python = process.env.PYTHON ?? (isWin ? 'py' : 'python3');
const venvPython = isWin ? join(venv, 'Scripts', 'python.exe') : join(venv, 'bin', 'python');

function run(cmd, args) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', cwd: root, shell: false });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

if (!existsSync(venvPython)) {
  run(python, isWin && python === 'py' ? ['-3', '-m', 'venv', venv] : ['-m', 'venv', venv]);
}

run(venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip']);
run(venvPython, ['-m', 'pip', 'install', '-r', requirements]);

console.log(`Python research environment ready: ${venv}`);
