import 'dotenv/config';
import { analyze } from './analyze';
import { renderAnalysis } from './render';
import { runSetup } from './setup';
import { watch } from './watch';
import { paper } from './paper';

const USAGE = [
  'Usage:',
  '  pumpdeck setup                    — first-run wizard: store API keys in OS keychain',
  '  pumpdeck analyze <mint> [--no-color]',
  '  pumpdeck watch [--no-color]       — live scored feed from PumpPortal',
  '  pumpdeck paper [--balance <sol>] [--buy <sol>] [--id <name>] [--reset]',
  '                                    — live paper-trade the strategy; see would-be P&L',
].join('\n');

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;

  if (command === 'setup') {
    await runSetup(rest);
    return 0;
  }

  if (command === 'watch') {
    return watch(rest);
  }

  if (command === 'paper') {
    return paper(rest);
  }

  if (command !== 'analyze') {
    process.stdout.write(`${USAGE}\n`);
    return command === undefined ? 0 : 1;
  }

  const mint = rest.find((arg) => !arg.startsWith('-'));
  if (mint === undefined) {
    process.stderr.write(`error: missing <mint>\n${USAGE}\n`);
    return 1;
  }

  const color =
    Boolean(process.stdout.isTTY) &&
    !rest.includes('--no-color') &&
    process.env.NO_COLOR === undefined;

  try {
    const { snapshot, report, warnings } = await analyze(mint);
    for (const warning of warnings) process.stderr.write(`warning: ${warning}\n`);
    process.stdout.write(`${renderAnalysis(snapshot, report, { color })}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

void main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    process.stderr.write(`fatal: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  },
);
