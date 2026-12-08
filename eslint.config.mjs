import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import eslintConfigPrettier from 'eslint-config-prettier';
import nodePlugin from 'eslint-plugin-n';

export default tseslint.config(
  {
    ignores: ['dist/**', 'coverage/**']
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  nodePlugin.configs['flat/recommended-module'],
  eslintConfigPrettier,
  {
    languageOptions: {
      ecmaVersion: 2022,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname
      }
    },
    rules: {
      '@typescript-eslint/no-use-before-define': 'off',
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: true }],
      '@typescript-eslint/ban-ts-comment': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-deprecated': 'warn',
      'n/prefer-node-protocol': 'error',
      // lint:types checks that every import resolves
      'n/no-missing-import': 'off',
      // the bin is dist/cli.js, which the rule compares the sources against
      'n/hashbang': ['error', { additionalExecutables: ['src/cli.ts'] }]
    }
  },
  {
    files: ['test/**'],
    rules: {
      // stable from 22.16, which the rule does not know; the tests need 22.18
      // anyway, as they start the CLI from its TypeScript sources
      'n/no-unsupported-features/node-builtins': ['error', { ignores: ['import.meta.dirname', 'import.meta.filename'] }]
    }
  }
);
