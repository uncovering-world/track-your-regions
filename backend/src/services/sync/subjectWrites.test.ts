/**
 * What a run writes of a place's subject lines (#2650): the gate, a curator's
 * claim and the rule that a subject stands on one line, on places a traveller
 * knows.
 */

import { describe, expect, it } from 'vitest';
import type { CommemoratedSubject, Commemorates, CommemorationVia, Depicts, DepictionStep } from '@tyr/shared/commemorates';
import type { HeldLines } from '../../db/subjectWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import type { ChangeSetResult } from './changeSet.js';
import {
  decideSubjects, otherLinesWritten, proposedLines, readingOfNobody, withSubjectChanges, type SubjectGate,
} from './subjectWrites.js';

const MONUMENTS = 6;
const stated = (item: string, label: string, statement: string, role?: string): CommemoratedSubject => ({
  item, label, articleUrl: null, readFrom: 'statement', statement, ...(role ? { role } : {}),
});
// The Lincoln Memorial (Q213559) commemorates Abraham Lincoln (Q91), as its P547 statement says.
const LINCOLN = stated('Q91', 'Abraham Lincoln', 'Q213559$0a1b2c3d-0000-4000-8000-000000000001');
// Big Vishnu (Q12498977): Vishnu (Q11380) and Garuda (Q188676).
const VISHNU = stated('Q11380', 'Vishnu', 'Q12498977$0a1b2c3d-0000-4000-8000-000000000002');
const GARUDA = stated('Q188676', 'Garuda', 'Q12498977$0a1b2c3d-0000-4000-8000-000000000003');
const line = (via: CommemorationVia, ...subjects: CommemoratedSubject[]): Commemorates => ({ via, subjects });
const shows = (via: DepictionStep | 'curator', ...subjects: CommemoratedSubject[]): Depicts => ({ via, subjects });
const held = (value: Commemorates, sourceId = MONUMENTS) => ({ value, sourceIds: [sourceId] });
const open: SubjectGate = { sourceId: MONUMENTS, held: false, claimed: [] };
const gated: SubjectGate = { ...open, held: true };

describe('a run writing a place\'s lines', () => {
  it('writes a line read for the first time, and files it as written', () => {
    const decision = decideSubjects({}, { commemorates: line('commemorates', LINCOLN), depicts: null }, open);
    expect(decision.write).toEqual({ commemorates: { value: line('commemorates', LINCOLN), sourceId: MONUMENTS } });
    expect(decision.written.map((change) => [change.field, change.old, change.new])).toEqual([
      ['subjects.commemorates', null, line('commemorates', LINCOLN)],
    ]);
  });

  it('asks nothing of a reading naming the same subjects, and refreshes a label where the gate lets it', () => {
    const stored: HeldLines = { commemorates: held(line('commemorates', { ...LINCOLN, label: 'Lincoln' })) };
    const reading = { commemorates: line('commemorates', LINCOLN), depicts: null };
    const refreshed = decideSubjects(stored, reading, open);
    expect(refreshed.write.commemorates?.value).toEqual(line('commemorates', LINCOLN));
    expect([refreshed.written, refreshed.held]).toEqual([[], []]);
    expect(decideSubjects(stored, reading, gated)).toEqual({ write: {}, written: [], held: [], claimed: [] });
  });

  it('holds a change of subjects on a place a reader sees, and writes nothing', () => {
    const stored: HeldLines = { commemorates: held(line('commemorates', VISHNU)) };
    const decision = decideSubjects(stored, { commemorates: line('commemorates', VISHNU, GARUDA), depicts: null }, gated);
    expect(decision.write).toEqual({});
    expect(decision.held.map((change) => [change.field, change.held])).toEqual([['subjects.commemorates', true]]);
  });

  it('takes off a line the runs wrote where the reading names nobody, through the same gate', () => {
    const stored: HeldLines = { commemorates: held(line('commemorates', LINCOLN)) };
    const nobody = { commemorates: null, depicts: null };
    expect(decideSubjects(stored, nobody, open).write).toEqual({ commemorates: { value: null, sourceId: MONUMENTS } });
    expect(decideSubjects(stored, nobody, gated).held.map((change) => change.new)).toEqual([null]);
  });

  it('keeps a curator\'s claimed line, an empty one included, and files a reading naming others as a conflict', () => {
    // India Gate: a curator's word that it commemorates nobody the runs can name.
    const stored: HeldLines = { commemorates: held(line('curator'), CURATOR_SOURCE_ID) };
    const claimed = { ...open, claimed: ['subjects.commemorates'] };
    const decision = decideSubjects(stored, { commemorates: line('commemorates', LINCOLN), depicts: null }, claimed);
    expect(decision.write).toEqual({});
    expect(decision.claimed.map((change) => [change.field, change.curatedConflict])).toEqual([['subjects.commemorates', true]]);
    expect(decideSubjects(stored, { commemorates: null, depicts: null }, claimed).claimed).toEqual([]);
  });

  it('leaves out of its line whoever a curator\'s claimed other line lists (#2436)', () => {
    // Big Vishnu's curator listed Vishnu under Depicts; the run reads Vishnu and Garuda as commemorated.
    const stored: HeldLines = { depicts: held(line('curator', { ...VISHNU, readFrom: undefined, statement: undefined }), CURATOR_SOURCE_ID) };
    const claimed = { ...open, claimed: ['subjects.depicts'] };
    const both = decideSubjects(stored, { commemorates: line('commemorates', VISHNU, GARUDA), depicts: null }, claimed);
    expect(both.write).toEqual({ commemorates: { value: line('commemorates', GARUDA), sourceId: MONUMENTS } });
    const only = decideSubjects(stored, { commemorates: line('commemorates', VISHNU), depicts: null }, claimed);
    expect(only.write).toEqual({});
  });
});

describe('a line no reader stands behind (ADR-0190)', () => {
  it('is read as nobody, and taken off through the gate', () => {
    const stored: HeldLines = { commemorates: held(line('commemorates', LINCOLN)) };
    const reading = readingOfNobody(stored, []);
    expect(reading).toEqual({ commemorates: null, depicts: null });
    expect(decideSubjects(stored, reading, { ...open, sourceId: 4 }).write).toEqual({ commemorates: { value: null, sourceId: 4 } });
    expect(decideSubjects(stored, reading, { ...gated, sourceId: 4 }).held).toHaveLength(1);
  });

  it("keeps a curator's claimed line, which asks nothing", () => {
    const stored: HeldLines = { depicts: held(shows('curator', VISHNU, GARUDA), CURATOR_SOURCE_ID) };
    const claimed = { ...open, sourceId: 4, claimed: ['subjects.depicts'] };
    expect(decideSubjects(stored, readingOfNobody(stored, claimed.claimed), claimed)).toEqual({ write: {}, written: [], held: [], claimed: [] });
  });
});

describe('a line as a set of subjects (#2144)', () => {
  // The Monument to Minin and Pozharsky (Q187531) depicts Dmitry Pozharsky
  // (Q15756) and Kuzma Minin (Q469785), and names no one by P547.
  const POZHARSKY = stated('Q15756', 'Dmitry Pozharsky', 'Q187531$0a1b2c3d-0000-4000-8000-000000000004');
  const MININ = stated('Q469785', 'Kuzma Minin', 'Q187531$0a1b2c3d-0000-4000-8000-000000000005');
  const both: HeldLines = { depicts: held(line('depicts', POZHARSKY, MININ)) };
  const reads = (...subjects: CommemoratedSubject[]) => ({ commemorates: null, depicts: shows('depicts', ...subjects) });

  it('asks nothing when the same people come back in another order, re-labelled, or by another step', () => {
    for (const reading of [reads(MININ, POZHARSKY), reads({ ...MININ, label: 'Kuzma Minin (merchant)' }, POZHARSKY)]) {
      const decision = decideSubjects(both, reading, gated);
      expect([decision.written, decision.held, decision.claimed]).toEqual([[], [], []]);
    }
    expect(decideSubjects(both, { commemorates: null, depicts: shows('main-subject', POZHARSKY, MININ) }, gated).held).toEqual([]);
  });

  it('holds a role a reading gains, as the card words it differently (#2485)', () => {
    expect(decideSubjects(both, reads({ ...POZHARSKY, role: 'warrior' }, MININ), gated).held).toHaveLength(1);
  });

  it('keeps the form a curator gave a figure against a reading without it, and asks nothing of the same people', () => {
    const curators: HeldLines = { depicts: held(line('curator', { ...POZHARSKY, role: 'warrior' }, MININ), CURATOR_SOURCE_ID) };
    const claimed = { ...open, claimed: ['subjects.depicts'] };
    expect(decideSubjects(curators, reads(POZHARSKY, MININ), claimed).claimed).toHaveLength(1);
    expect(decideSubjects(curators, reads({ ...POZHARSKY, role: 'warrior' }, { ...MININ, label: 'Minin' }), claimed).claimed).toEqual([]);
  });
});

describe('the run\'s change set', () => {
  const unchanged: ChangeSetResult = { changeType: 'unchanged', changedFields: [], significance: null, curatedConflicts: [], heldFields: [] };

  it('files each bucket where computeChangeSet files a field, and makes a row updated only by what was written', () => {
    const written = withSubjectChanges(unchanged, decideSubjects({}, { commemorates: line('commemorates', LINCOLN), depicts: null }, open));
    expect([written.changeType, written.changedFields.length]).toEqual(['updated', 1]);
    const stored: HeldLines = { commemorates: held(line('commemorates', VISHNU)) };
    const heldSet = withSubjectChanges(unchanged, decideSubjects(stored, { commemorates: line('commemorates', GARUDA), depicts: null }, gated));
    expect([heldSet.changeType, heldSet.heldFields.length]).toEqual(['unchanged', 1]);
    expect(withSubjectChanges(unchanged, undefined)).toBe(unchanged);
  });
});

describe('the lines a curator takes from a run', () => {
  it('names the other line a taken line rewrote, for the trail (#2476)', () => {
    const taken = { depicts: shows('depicts', GARUDA) };
    expect(otherLinesWritten({ depicts: { value: taken.depicts, sourceId: MONUMENTS } }, taken)).toBeUndefined();
    expect(otherLinesWritten({
      depicts: { value: taken.depicts, sourceId: MONUMENTS }, commemorates: { value: line('commemorates', VISHNU), sourceId: MONUMENTS },
    }, taken)).toEqual([{ field: 'subjects.commemorates', written: line('commemorates', VISHNU) }]);
  });

  it('reads each line its change record proposes, null where the run proposed none', () => {
    expect(proposedLines([
      { field: 'subjects.commemorates', new: line('commemorates', LINCOLN) },
      { field: 'subjects.depicts', new: null },
      { field: 'name', new: 'Lincoln Memorial' },
    ])).toEqual({ commemorates: line('commemorates', LINCOLN), depicts: null });
  });
});
