/**
 * What a run writes of a place's subject lines (#2650): the gate, a curator's
 * claim and the rule that a subject stands on one line, on places a traveller
 * knows.
 */

import { describe, expect, it } from 'vitest';
import { withFiled } from './gate.js';
import type { CommemoratedSubject, Commemorates, CommemorationVia, Depicts, DepictionStep } from '@tyr/shared/commemorates';
import type { HeldLines } from '../../db/subjectWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import type { ChangeSetResult } from './changeSet.js';
import {
  decideSubjects, otherLinesWritten, proposedLines, readingOfNobody, withHeldFacts, type SubjectGate,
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

  // The plaque at Fordhook in London, where Ada Lovelace (Q7259) lived (ADR-0277).
  const ADA: CommemoratedSubject = { item: 'Q7259', label: 'Ada Lovelace', articleUrl: null, readFrom: 'map-tag' };

  it('writes what a person did at their marker once a run reads it, and files no change of the line', () => {
    const stored: HeldLines = { commemorates: held(line('map-subject', ADA), 14) };
    const read = { ...ADA, acts: ['lived' as const], near: true };
    const decision = decideSubjects(stored, { commemorates: line('map-subject', read), depicts: null }, { ...open, sourceId: 14 });
    expect(decision).toEqual({
      write: { commemorates: { value: line('map-subject', read), sourceId: 14 } }, written: [], held: [], claimed: [],
    });
  });

  it('keeps what the line holds of a person whose acts the run did not read', () => {
    const lived = { ...ADA, acts: ['lived' as const], near: true, untilYear: 1852 };
    const stored: HeldLines = { commemorates: held(line('map-subject', lived), 14) };
    const unread = { commemorates: line('map-subject', ADA), depicts: null };
    expect(decideSubjects(stored, unread, { ...open, sourceId: 14 }).write).toEqual({});
    const relabelled = { commemorates: line('map-subject', { ...ADA, label: 'Ada, Countess of Lovelace' }), depicts: null };
    expect(decideSubjects(stored, relabelled, { ...open, sourceId: 14 }).write.commemorates?.value)
      .toEqual(line('map-subject', { ...lived, label: 'Ada, Countess of Lovelace' }));
    // Another source's line of the same person says whom, and takes no acts over.
    expect(withHeldFacts(line('map-subject', lived), line('commemorates', ADA))).toEqual(line('commemorates', ADA));
  });

  it("leaves what a curator says a person did there, and asks them nothing while the marker names the same people (ADR-0279)", () => {
    const ada = { item: ADA.item, label: ADA.label, articleUrl: null };
    const stored: HeldLines = { commemorates: held({ via: 'curator', subjects: [{ ...ada, acts: ['died'], near: false }] }, 11) };
    const gate = { ...open, sourceId: 14, claimed: ['subjects.commemorates'] };
    expect(decideSubjects(stored, { commemorates: line('map-subject', { ...ADA, acts: ['lived'], near: true }), depicts: null }, gate))
      .toEqual({ write: {}, written: [], held: [], claimed: [] });
  });

  // Who she was and her article, as the kept copies say (#3363).
  const WHO = { articleUrl: 'https://en.wikipedia.org/wiki/Ada_Lovelace', description: 'English mathematician (1815–1852)' };

  it('writes who a person was as it does a label, and keeps it where no copy says', () => {
    const stored: HeldLines = { commemorates: held(line('map-subject', ADA), 14) };
    const told = line('map-subject', { ...ADA, ...WHO });
    const gate = { ...open, sourceId: 14 };
    expect(decideSubjects(stored, { commemorates: told, depicts: null }, gate))
      .toEqual({ write: { commemorates: { value: told, sourceId: 14 } }, written: [], held: [], claimed: [] });
    expect(decideSubjects({ commemorates: held(told, 14) }, { commemorates: line('map-subject', ADA), depicts: null }, gate).write).toEqual({});
  });

  it("fills in who a person was on a curator's own list, and changes nothing else of it", () => {
    const said = { item: ADA.item, label: 'Ada King', articleUrl: null, acts: ['died' as const], near: false };
    const other = { item: LINCOLN.item, label: LINCOLN.label, articleUrl: null, acts: [], near: false };
    const stored: HeldLines = { commemorates: held({ via: 'curator', subjects: [other, said] }, CURATOR_SOURCE_ID) };
    const gate = { ...open, sourceId: 14, claimed: ['subjects.commemorates'] };
    const read = { commemorates: line('map-subject', { ...ADA, ...WHO, acts: ['lived' as const], near: true }), depicts: null };
    const filled = { via: 'curator' as const, subjects: [other, { ...said, ...WHO }] };
    expect(decideSubjects(stored, read, gate).write).toEqual({ commemorates: { value: filled, sourceId: CURATOR_SOURCE_ID } });
    // Their own words stay, and a line another source reads is not filled.
    const own = { via: 'curator' as const, subjects: [other, { ...said, ...WHO, description: 'the first programmer' }] };
    expect(decideSubjects({ commemorates: held(own, CURATOR_SOURCE_ID) }, read, gate).write).toEqual({});
    expect(decideSubjects(stored, { ...read, commemorates: { ...read.commemorates, via: 'commemorates' } }, gate).write).toEqual({});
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

describe('a line the pass could not read', () => {
  // The Soviet War Memorial in the Tiergarten (Q32660126): its lead names the Battle of Berlin (Q154182),
  // which two models read alike; on a pass whose model calls failed, nothing new is known of it.
  const BATTLE_OF_BERLIN: CommemoratedSubject = { item: 'Q154182', label: 'Battle of Berlin', articleUrl: null, readFrom: 'lead-reading' };
  const stored: HeldLines = { commemorates: held(line('lead', BATTLE_OF_BERLIN)) };
  const unread = { commemorates: null, depicts: null, unread: ['commemorates'] as const };

  it('stands as the place holds it, with nothing written, held or filed, on a place a reader sees or not', () => {
    const nothing = { write: {}, written: [], held: [], claimed: [] };
    expect(decideSubjects(stored, unread, open)).toEqual(nothing);
    expect(decideSubjects(stored, unread, gated)).toEqual(nothing);
    expect(decideSubjects({}, unread, open)).toEqual(nothing);
  });

  it('files again the proposal an earlier pass held and nobody answered, so the curator is still asked', () => {
    const proposed = line('lead', BATTLE_OF_BERLIN);
    expect(decideSubjects({}, unread, gated, { commemorates: proposed }).held.map((change) => [change.field, change.old, change.new, change.held]))
      .toEqual([['subjects.commemorates', null, proposed, true]]);
    // Nothing is held where the gate no longer holds the place, the line is claimed, or the place already holds what was proposed.
    expect(decideSubjects({}, unread, open, { commemorates: proposed }).held).toEqual([]);
    expect(decideSubjects(stored, unread, { ...gated, claimed: ['subjects.commemorates'] }, { commemorates: null }).held).toEqual([]);
    expect(decideSubjects(stored, unread, gated, { commemorates: line('commemorates', BATTLE_OF_BERLIN) }).held).toEqual([]);
  });

  it('still lets the line the pass read through, less whoever the standing line lists', () => {
    const depicts = shows('depicts', { ...BATTLE_OF_BERLIN, readFrom: 'statement', statement: 'Q32660126$0a1b2c3d-0000-4000-8000-000000000004' }, GARUDA);
    const decision = decideSubjects(stored, { ...unread, depicts }, open);
    expect(decision.write).toEqual({ depicts: { value: shows('depicts', GARUDA), sourceId: MONUMENTS } });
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
    const written = withFiled(unchanged, decideSubjects({}, { commemorates: line('commemorates', LINCOLN), depicts: null }, open));
    expect([written.changeType, written.changedFields.length]).toEqual(['updated', 1]);
    const stored: HeldLines = { commemorates: held(line('commemorates', VISHNU)) };
    const heldSet = withFiled(unchanged, decideSubjects(stored, { commemorates: line('commemorates', GARUDA), depicts: null }, gated));
    expect([heldSet.changeType, heldSet.heldFields.length]).toEqual(['unchanged', 1]);
    expect(withFiled(unchanged, undefined)).toBe(unchanged);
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
