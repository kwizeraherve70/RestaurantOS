import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';

import { sharedRules } from './base.js';

/** Flat config for the Next.js app. */
const config = [
  { ignores: ['.next/**', 'next-env.d.ts', '.turbo/**', 'eslint.config.js'] },
  ...nextVitals,
  ...nextTs,
  {
    settings: { 'import/internal-regex': '^(@resto/|@/)' },
    rules: sharedRules,
  },
  prettier,
];

export default config;
