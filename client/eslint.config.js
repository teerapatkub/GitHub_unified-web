import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // pixelfx's core and its arcane helpers are vendored as they are (MIT,
  // src/fx/pixelfx/README.md); our own effects next to them are still linted.
  globalIgnores(['dist', 'public/pyodide', 'src/fx/pixelfx/core', 'src/fx/pixelfx/fx/arcane/_lib.js']),
  {
    files: ['public/pyodideWorker.js'],
    languageOptions: {
      globals: {
        ...globals.worker,
        importScripts: 'readonly',
        loadPyodide: 'readonly',
      },
    },
  },
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
    },
  },
])
