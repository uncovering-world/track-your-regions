import { defineConfig } from 'vitest/config';

/**
 * The live lane (#1200): each question a source run asks an outside service,
 * asked once for real (`src/**\/*.live.test.ts`). Run by hand with
 * `npm run test:live` and weekly by `.github/workflows/live-questions.yml`,
 * never as a gate (`docs/tech/gates.md` § The live questions).
 *
 * The robots check stays on, as in a run, and the files run one at a time,
 * since a run asks one question of a host at a time.
 */
export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.live.test.ts'],
    fileParallelism: false,
    // A case waits out a busy service for up to two minutes
    // (LIVE_WAIT_BUDGET_MS), and a SPARQL question may take a minute to answer.
    testTimeout: 600_000,
  },
});
