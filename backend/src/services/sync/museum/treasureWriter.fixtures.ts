import type { MadeDate } from '@tyr/shared/lifetime';
import type { vi } from 'vitest';
import { MADE_COLUMNS, madeParams } from '../../../db/workColumns.js';

/**
 * A catalogue the works' writer is run against with no database: every
 * statement is answered by what it asks, so a test names the works stored
 * before the run and what the writes answer, not the order of the statements.
 */

type Row = Record<string, unknown>;
type Call = [string, unknown[]];

/** A stored work's made columns, as its row is read. */
export function madeRow(made: MadeDate | number | null): Row {
  const values = madeParams(typeof made === 'number' ? { year: made, month: null, day: null, span: null, circa: false } : made);
  return Object.fromEntries(MADE_COLUMNS.map((column, i) => [column, values[i]]));
}

const WORK = /^\s*INSERT INTO treasures/;
const LINK = /INSERT INTO experience_treasures \(/;

export function scriptedCatalogue(query: ReturnType<typeof vi.fn>) {
  let stored: Row[] = [];
  let first = false;
  let works: (Row | Error)[] = [];
  let links: (Row | undefined)[] = [];
  let failing: { on: RegExp; error: Error } | null = null;

  const answer = (sql: string, params: unknown[] = []): Row[] => {
    if (failing?.on.test(sql)) throw failing.error;
    if (/FROM treasures WHERE external_id = \$1 FOR UPDATE/.test(sql)) return stored.filter(row => row.external_id === params[0]);
    if (/AS first/.test(sql)) return [{ first }];
    if (WORK.test(sql)) {
      const work = works.shift();
      if (work instanceof Error) throw work;
      return work ? [work] : [];
    }
    if (LINK.test(sql)) {
      const link = links.shift();
      return link ? [link] : [];
    }
    // The museum's row, which the writes under its lock require.
    return /^SELECT id FROM experiences WHERE id = \$1/.test(sql) ? [{ id: params[0] }] : [];
  };
  const calls = (statement: RegExp) => (query.mock.calls as Call[]).filter(([sql]) => statement.test(sql));

  return {
    /** Forget every call and every answer given so far. */
    reset(): void {
      [stored, first, works, links, failing] = [[], false, [], [], null];
      query.mockReset();
      query.mockImplementation(async (sql: unknown, params?: unknown[]) => ({ rows: answer(String(sql), params) }));
    },
    /** The works as the catalogue holds them, and whether these are the source's first at the museum (ADR-0230): by default not. */
    holds(rows: Row[], firstWorks = false): void { [stored, first] = [rows, firstWorks]; },
    /** What the next work's write answers, or the error it fails with; then its link's row, none for one that was there. */
    writes(work: Row | Error, link?: Row): void { works.push(work); links.push(link); },
    failsOn(on: RegExp, error: Error): void { failing = { on, error }; },
    /** The statements that wrote the works, and those that linked them, in order. */
    workCalls: (): Call[] => calls(WORK),
    linkCalls: (): Call[] => calls(LINK),
    /** The columns the first work's write kept as the catalogue has them (`keptOfWork`). */
    kept(): unknown {
      const [sql, params] = calls(WORK)[0];
      return params[Number(/name = CASE WHEN \('name' = ANY\(\$(\d+)::text\[\]\)\) THEN treasures\.name/.exec(sql)![1]) - 1];
    },
  };
}
