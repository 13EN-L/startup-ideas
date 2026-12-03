// Classification benchmark: real AI calls (Claude Haiku, then Gemini's review)
// through the FocusGarden service, so it is kept out of `npm test` (and
// Stryker). No API key needed. Run with `npm run test:benchmark`.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/benchmark/**/*.benchmark.test.ts'],
    // Per test: 3 runs of a Haiku call and a Gemini review, paced, plus retries when the service is busy.
    testTimeout: 600_000,
  },
});
