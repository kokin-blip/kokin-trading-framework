import { resolve } from 'path';
import { execFileSync } from 'node:child_process';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Modules that cannot be bundled: Electron runtime built-in + native addons
const NATIVE_EXTERNALS = ['electron', 'better-sqlite3', 'keytar'];
const git = (args: string[]): string => {
  try {
    return execFileSync('git', args, { cwd: __dirname, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};
const BUILD_REVISION = `${git(['rev-parse', '--short=12', 'HEAD']) || 'unknown'}${git(['status', '--porcelain']) ? '-dirty' : ''}`;
const BUILT_AT = new Date().toISOString();

export default defineConfig({
  main: {
    define: {
      __KOKIN_BUILD_REVISION__: JSON.stringify(BUILD_REVISION),
      __KOKIN_BUILT_AT__: JSON.stringify(BUILT_AT),
    },
    build: {
      externalizeDeps: false,
      rollupOptions: {
        external: [...NATIVE_EXTERNALS, /^electron\/.+/],
        input: {
          index: resolve(__dirname, 'src/app/main/index.ts'),
          'research-worker': resolve(__dirname, 'src/app/main/research-worker.ts'),
        },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: {
        external: [...NATIVE_EXTERNALS, /^electron\/.+/],
        input: { index: resolve(__dirname, 'src/app/preload/index.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/app/renderer'),
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/app/renderer/index.html') },
      },
    },
  },
});
