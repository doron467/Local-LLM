import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tsconfig = path.resolve(here, '../../tsconfig.json');
const config = {
  rootDir: here,
  testEnvironment: 'node',
  preset: 'ts-jest/presets/default-esm',
  testMatch: ['<rootDir>/**/*.test.ts'],
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  modulePaths: ['/usr/local/lib/node_modules'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { useESM: true, tsconfig, diagnostics: false }],
  },
};

export default config;
