import nextConfig from 'eslint-config-next';
import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import i18nPlugin from './eslint-plugin-i18n.js';

/** @type {import('eslint').Linter.Config[]} */
const eslintConfig = [
  {
    // Sub-projects with their own toolchains (and, for mobile, their own
    // React Native lint rules), plus generated and vendored output.
    ignores: [
      'mobile/**',
      'lib/generated/**',
      'backend/**',
      'contracts/**',
      'load-tests/**',
      'infrastructure/**',
      'helm/**',
      'public/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'next-env.d.ts',
    ],
  },
  ...nextConfig,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-unused-expressions': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
      'prefer-const': 'warn',
      'quotes': ['error', 'single', { avoidEscape: true }],
      'react/no-unescaped-entities': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/exhaustive-deps': 'warn'
    }
  },
  {
    // Enforce extracted translation strings on localized admin pages (#2003).
    files: [
      'app/admin/bounties/page.tsx',
      'app/admin/reports/page.tsx',
    ],
    plugins: {
      i18n: i18nPlugin,
    },
    rules: {
      'i18n/no-literal-string': 'error',
    },
  }
];

export default eslintConfig;
