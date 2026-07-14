import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'out/**',
      'node_modules/**',
      'coverage/**',
      'data/**',
      'scripts/**',
      'build/**',
      'research/python/.venv/**',
      'research/output/**',
      '*.config.js',
      '*.config.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // CLAUDE.md §3/§4 boundary: `core` is the framework-agnostic brain and must
    // never depend on the shells (cli/app) or any UI framework. Enforced here so
    // a stray import fails lint instead of quietly coupling the layers.
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/cli', '**/cli/**', '**/app', '**/app/**'],
              message:
                'core must not import from cli or app — keep the brain shell-agnostic (CLAUDE.md §4).',
            },
            {
              group: ['electron', 'electron/*', 'react', 'react-dom', 'react/*', 'react-dom/*'],
              message:
                'core must stay framework-agnostic; no Electron/React in core (CLAUDE.md §3).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['tests/**/*.ts'],
    rules: {
      // Mock WebSocket subclasses legitimately capture `this` in their constructors.
      '@typescript-eslint/no-this-alias': 'off',
    },
  },
  prettier,
);
