import * as readline from 'node:readline';
import { createKeytarStore, type SecretKey, type SecretStore } from '../core/secrets';

const SECRETS: Array<{
  key: SecretKey;
  prompt: string;
  required: boolean;
  masked: boolean;
  validate?: (value: string) => string | null;
}> = [
  {
    key: 'rpc-url',
    prompt: 'Solana RPC URL (Helius / QuickNode / Chainstack)',
    required: true,
    masked: false,
    validate: (v) => {
      try {
        new URL(v);
        return null;
      } catch {
        return 'Must be a valid URL (e.g. https://rpc.helius.xyz/?api-key=...)';
      }
    },
  },
  {
    key: 'pumpportal-key',
    prompt: 'PumpPortal API key (optional — press Enter to skip)',
    required: false,
    masked: false,
  },
  {
    key: 'birdeye-key',
    prompt: 'Birdeye API key (optional — press Enter to skip)',
    required: false,
    masked: false,
  },
  {
    key: 'wallet-private-key',
    prompt: 'Hot wallet private key (optional — required for live trading, masked)',
    required: false,
    masked: true,
  },
];

function ask(rl: readline.Interface, prompt: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(`${prompt}: `, resolve);
  });
}

function maskInput(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    process.stdout.write(`${prompt}: `);

    let input = '';
    process.stdin.setRawMode?.(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');

    const handler = (char: string) => {
      if (char === '\r' || char === '\n') {
        process.stdin.setRawMode?.(false);
        process.stdin.pause();
        process.stdin.removeListener('data', handler);
        process.stdout.write('\n');
        rl.close();
        resolve(input);
      } else if (char === '') {
        // Ctrl+C
        process.stdout.write('\n');
        process.exit(0);
      } else if (char === '' || char === '\b') {
        // Backspace
        if (input.length > 0) input = input.slice(0, -1);
      } else {
        input += char;
      }
    };

    process.stdin.on('data', handler);
  });
}

/** Non-interactive flag parsing for scripted setup (non-secret fields only). */
function parseFlags(argv: string[]): Partial<Record<SecretKey, string>> {
  const result: Partial<Record<SecretKey, string>> = {};
  for (let i = 0; i < argv.length - 1; i++) {
    if (argv[i] === '--rpc-url') result['rpc-url'] = argv[i + 1] ?? '';
    if (argv[i] === '--pumpportal-key') result['pumpportal-key'] = argv[i + 1] ?? '';
    if (argv[i] === '--birdeye-key') result['birdeye-key'] = argv[i + 1] ?? '';
  }
  return result;
}

/**
 * First-run setup wizard. Prompts for each secret and stores it in the OS
 * keychain. Never prints stored values — only reports saved/skipped status.
 */
export async function runSetup(
  argv: string[] = [],
  store: SecretStore = createKeytarStore(),
): Promise<void> {
  const flags = parseFlags(argv);
  const isTTY = Boolean(process.stdin.isTTY);
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const saved: SecretKey[] = [];
  const skipped: SecretKey[] = [];

  process.stdout.write('\n=== PumpDeck Setup ===\n');
  process.stdout.write('Secrets are stored in your OS keychain and never logged.\n\n');

  for (const field of SECRETS) {
    // Non-interactive: use flag value if provided.
    const flagValue = flags[field.key];
    if (flagValue !== undefined) {
      if (flagValue.length === 0) {
        skipped.push(field.key);
        continue;
      }
      const err = field.validate?.(flagValue);
      if (err) {
        process.stderr.write(`  error: ${field.key}: ${err}\n`);
        process.exit(1);
      }
      await store.set(field.key, flagValue);
      saved.push(field.key);
      continue;
    }

    if (!isTTY) {
      skipped.push(field.key);
      continue;
    }

    let value: string;
    while (true) {
      if (field.masked) {
        value = await maskInput(field.prompt);
      } else {
        value = await ask(rl, field.prompt);
      }
      value = value.trim();

      if (value.length === 0) {
        if (field.required) {
          process.stdout.write('  This field is required.\n');
          continue;
        }
        skipped.push(field.key);
        break;
      }

      const validationError = field.validate?.(value);
      if (validationError) {
        process.stdout.write(`  ${validationError}\n`);
        continue;
      }

      await store.set(field.key, value);
      saved.push(field.key);
      break;
    }
  }

  rl.close();

  process.stdout.write('\n=== Setup Complete ===\n');
  for (const key of saved) process.stdout.write(`  ✓ ${key}: saved\n`);
  for (const key of skipped) process.stdout.write(`  - ${key}: skipped\n`);
  process.stdout.write('\nRun `pnpm cli analyze <mint>` to test your setup.\n\n');
}
