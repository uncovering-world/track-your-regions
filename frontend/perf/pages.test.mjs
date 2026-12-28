import { describe, expect, it } from 'vitest';
import { pathOf, placeholders, slugOf } from './pages.mjs';

const budgets = { worldView: 2, region: 2428, experience: 21796, port: 5173 };
const ADDRESS = 'http://localhost:{port}/wv/{worldView}/r/{region}/e/{experience}?of={region}';

describe('placeholders', () => {
  it("fills in the budgets file's own ids", () => {
    expect(placeholders(budgets, {}).fill(ADDRESS)).toBe('http://localhost:5173/wv/2/r/2428/e/21796?of=2428');
  });

  it("puts another database's before them", () => {
    const env = { PERF_WORLD_VIEW: '7', PERF_REGION: '42', PERF_EXPERIENCE: '1234', FRONTEND_PORT: '5180' };
    const { fill, worldView, port } = placeholders(budgets, env);
    expect(fill(ADDRESS)).toBe('http://localhost:5180/wv/7/r/42/e/1234?of=42');
    expect([worldView, port]).toEqual(['7', '5180']);
  });
});

describe('the name of a page', () => {
  it('is its address in a message and a file name in a report', () => {
    const url = 'http://frontend:5173/discover/wv/9001?kind=museums';
    expect(pathOf(url)).toBe('/discover/wv/9001?kind=museums');
    expect(slugOf(url)).toBe('discover-wv-9001-kind-museums');
  });
});
