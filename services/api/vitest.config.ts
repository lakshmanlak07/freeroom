import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['test/globalSetup.ts'],
    // Single-campus mode (FreeRoom Global): tests run as tenant `umass` unless they say otherwise.
    env: { TENANT_FALLBACK: 'umass' },
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
