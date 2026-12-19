/**
 * Publishing a run's two subject lines one at a time (#2476): each line is
 * reconciled against the other as the same proposal leaves it, so the order of
 * the two answers does not decide what the card says, and no subject ever
 * stands on both lines, which the one-line index refuses (#2650). Istanbul's
 * Republic Monument (Q1143790) is the case: run 919 proposed its dedication as
 * Atatürk, read from its memorials category, in place of the five people it
 * depicts, and the four others under *Depicts*. Published *Depicts* first, the
 * four were read as doubled by the dedication being replaced, and the line was
 * lost.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// The pairing drain opens a connection of its own, outside the fake client.
vi.mock('../../services/sync/mergeProposalFinder.js', () => ({
  drainPairing: vi.fn(async () => ({ places: 0, wholeCatalogue: false, open: 0, fromWikidata: 0, fromList: 0 })),
}));

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
    try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
  },
}));

vi.mock('../../services/sync/regionAssignmentService.js', () => ({
  worldViewsWithGeometry: vi.fn(async () => [1, 4]),
  assignRegionsForExperiences: vi.fn(async () => 3),
}));

import { grantScope, makeClient, mockedConnect, mockedQuery, publish } from './publishController.fixtures.js';
import { takenLineWrites } from '../../services/sync/subjectWrites.js';
import type { HeldLines } from '../../db/subjectWriter.js';
import type { Commemorates, Depicts } from '@tyr/shared/commemorates';

// The five figures as Wikidata's depicts statements name them, read off run 919's change.
const subject = (item: string, label: string) => ({ item, label, articleUrl: null, readFrom: 'category' as const });
const ATATURK = subject('Q5152', 'Mustafa Kemal Atatürk');
const FOUR = [
  subject('Q2636506', 'Semyon Aralov'), subject('Q186185', 'Kliment Voroshilov'),
  subject('Q328331', 'Fevzi Çakmak'), subject('Q183297', 'İsmet İnönü'),
];
const OLD_DEDICATION: Commemorates = { via: 'depicts', subjects: [ATATURK, ...FOUR] };
const NEW_DEDICATION: Commemorates = { via: 'memorials-category', subjects: [ATATURK] };
const NEW_DEPICTS: Depicts = { via: 'depicts', subjects: FOUR };
const FOUR_NAMES = FOUR.map((s) => s.label);

/** The place's dedication, as Monuments & memorials' run wrote it. */
const holding = (commemorates = OLD_DEDICATION, sourceIds = [6]): HeldLines => ({ commemorates: { value: commemorates, sourceIds } });

/** What a publish writes, as each line's subjects by name. */
const names = (write: ReturnType<typeof takenLineWrites>) => Object.fromEntries(Object.entries(write)
  .map(([line, value]) => [line, value?.value ? value.value.subjects.map((s) => s.label) : null]));

beforeEach(() => {
  mockedQuery.mockReset();
  mockedConnect.mockReset();
});

describe('two subject lines published one at a time (#2476)', () => {
  it('moves the depicted people off the dedication that still names them, when Depicts is published first', () => {
    // Read against the proposed dedication, Atatürk alone, none of the four is
    // doubled; the dedication gives them up now, as its open change does.
    const write = takenLineWrites(holding(), 6, { depicts: NEW_DEPICTS }, { commemorates: NEW_DEDICATION });
    expect(names(write)).toEqual({ depicts: FOUR_NAMES, commemorates: ['Mustafa Kemal Atatürk'] });
  });

  it('leaves the same card in either order, and as publishing both together does', () => {
    const together = takenLineWrites(holding(), 6, { commemorates: NEW_DEDICATION, depicts: NEW_DEPICTS });
    expect(names(together)).toEqual({ commemorates: ['Mustafa Kemal Atatürk'], depicts: FOUR_NAMES });
    const first = takenLineWrites(holding(), 6, { commemorates: NEW_DEDICATION }, { depicts: NEW_DEPICTS });
    expect(names(first)).toEqual({ commemorates: ['Mustafa Kemal Atatürk'] });
    const second = takenLineWrites(holding(NEW_DEDICATION), 6, { depicts: NEW_DEPICTS });
    expect(names(second)).toEqual({ depicts: FOUR_NAMES });
  });

  it("reads a dedication a curator claimed as the curator's, and never writes it", () => {
    // A curator kept the five as whom it commemorates: no publish takes that
    // line, so it is not open, and Depicts is cleared against it.
    const curators: Commemorates = { via: 'curator', subjects: [ATATURK, ...FOUR] };
    expect(names(takenLineWrites(holding(curators, [11]), 6, { depicts: NEW_DEPICTS }))).toEqual({ depicts: null });
  });

  it('still reads the dedication the place holds once its change is answered', () => {
    expect(names(takenLineWrites(holding(), 6, { depicts: NEW_DEPICTS }))).toEqual({ depicts: null });
  });
});

describe('what the publish hands the subject writer', () => {
  it("writes the line it takes as the membership's source read it, and no metadata", async () => {
    grantScope(6);
    const { client, queries } = makeClient({
      row: { curation_state: 'verified', pending_change_sync_log_id: 53, metadata: {}, curated_fields: [], membership_source_id: 6 },
      proposal: [
        { field: 'subjects.commemorates', old: OLD_DEDICATION, new: NEW_DEDICATION, held: true },
        { field: 'subjects.depicts', old: undefined, new: NEW_DEPICTS, held: true },
      ],
    });
    await publish({ heldFields: ['subjects.depicts'], expectedSyncLogId: 53 }, client);
    // The fake place holds no line, so the depicts line is written whole, by Monuments & memorials.
    const inserted = queries.find((q) => q.sql.includes('INSERT INTO experience_subjects '));
    expect(JSON.parse(String(inserted?.params[1])).map((row: { label: string; source_id: number }) => [row.label, row.source_id]))
      .toEqual(FOUR.map((s) => [s.label, 6]));
    expect(queries.some((q) => /UPDATE experiences[\s\S]*metadata =/.test(q.sql))).toBe(false);
  });
});
