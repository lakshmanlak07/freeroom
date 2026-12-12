import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['test/globalSetup.ts'],
    // Single-campus mode (FreeRoom Global): tests run as tenant `umass` unless they say otherwise.
    env: { TENANT_FALLBACK: 'umass' },
    testTimeout: 180_000, // CI runners with a slow DynamoDB Local took >60s on seed-heavy tests
    hookTimeout: 120_000,
  },
});
