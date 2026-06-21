import { resolve } from 'path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Modules that cannot be bundled: Electron runtime built-in + native addons
const NATIVE_EXTERNALS = ['electron', 'better-sqlite3', 'keytar'];

export default defineConfig({
  main: {
    build: {
      externalizeDeps: false,
      rollupOptions: {
        external: [...NATIVE_EXTERNALS, /^electron\/.+/],
        input: { index: resolve(__dirname, 'src/app/main/index.ts') },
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
