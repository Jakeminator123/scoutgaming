import { defineConfig } from 'oxlint';

export default defineConfig({
  plugins: ['eslint', 'typescript', 'unicorn', 'oxc', 'import', 'react', 'jsx-a11y', 'nextjs'],
  categories: { correctness: 'error' },
  options: { denyWarnings: true, reportUnusedDisableDirectives: 'error' },
  ignorePatterns: ['nystart/**'],
  rules: {
    'import/no-cycle': 'error',
    'no-unused-vars': 'error',
    'react/rules-of-hooks': 'error',
    'react/exhaustive-deps': 'error',
    // @ts-nocheck stänger av typkontrollen för en hel fil. @ts-expect-error med ett skäl går bra.
    'typescript/ban-ts-comment': 'error',
  },
  overrides: [
    {
      // Samma frö ska alltid ge samma runda: ingen klocka, ingen egen slump, inget nät och ingen miljö.
      files: ['spel/*/karna/**', 'spel/*/kontrakt/**'],
      rules: {
        'no-restricted-properties': [
          'error',
          { object: 'Math', property: 'random', message: 'Slumpen skickas in som argument.' },
          { object: 'Date', property: 'now', message: 'Klockan skickas in som argument.' },
        ],
        'no-restricted-globals': ['error', 'fetch', 'process', 'setTimeout', 'setInterval', 'Intl'],
        'no-restricted-imports': [
          'error',
          { patterns: [{ group: ['node:*', '!node:crypto'], message: 'Ren kod läser inga Node-moduler utom createHash.' }] },
        ],
      },
    },
  ],
});
