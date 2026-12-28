/**
 * What a row of the curation log can still take back, and what is said where a
 * later act has moved on (#958). The families' own rules are held in
 * `curationLog.test.ts`; here, that one question is asked of all six, and that
 * the later act named is the one that settled the row.
 */

import { describe, expect, it } from 'vitest';
import type { CurationLogEntry } from '../../api/curation';
import { editNote, offeredLabels, takeBackLabel, takeBacksOf, whySettled } from './takeBacks';

const YEAR = new Date().getFullYear();
const PLACE = 202;

function row(id: number, action: string, details: Record<string, unknown>, over: Partial<CurationLogEntry> = {}): CurationLogEntry {
  return {
    id, action, details, created_at: new Date(YEAR, 10, 12, 10).toISOString(), curator_name: 'Anna', region_id: null, region_name: null,
    folded_id: null, folded_name: null, kind_id: null, kind_name: null, membership_id: null, reason_code: null, takeable: false, batch: null,
    ...over,
  } as CurationLogEntry;
}
const day = new Date(YEAR, 10, 12).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

const MERGED = row(1, 'merged', { mergeId: 12, survivorId: PLACE, foldedId: 9701 });
const SEPARATED = row(2, 'separated', { separationId: 4, originalId: PLACE, separatedId: 9702 });
const ITEMS = row(3, 'component_items_answered', {
  accepted: [{ recordId: 501, point: 'Bologa', item: 'Q98501', label: 'Castrul Bologa' }], refused: [],
});
const PAIR = row(4, 'merge_proposal_answered', { proposalId: 51, otherId: 15334, answer: 'two' });
const SERIES = row(5, 'series_question_answered', { answer: 'not_series' });
const KEPT_OUT = row(6, 'kept_out', { kind: 'Squares & streets' }, { membership_id: 7101, takeable: true });
const ARRIVAL = row(7, 'arrival_refused', { note: null }, { membership_id: 7101, takeable: true });
const TAKEN_OUT = row(7, 'marked_former', { takenOutOfKind: true }, { membership_id: 7101, takeable: true });
const REJECTED = row(12, 'rejected', { before: { assignment: 'auto', rejected: false } }, { region_id: 310 });
const TURNED_DOWN = row(13, 'contents_refused', {
  locations: 1, treasureLinks: 2, refusedRecordIds: [31], refusedTreasureIds: [88, 89],
}, { membership_id: 7101 });
const PLACED = row(10, 'work_placed', { workId: 88, item: 'Q204221', name: 'Book of Kells' });
const DROPPED = row(14, 'marked_former', { membership: { old: 'present', new: 'former' }, note: null });

describe('what a row can take back', () => {
  it.each([
    [MERGED, { of: 'merge', mergeId: 12 }, 'Undo this merge'],
    [SEPARATED, { of: 'separation', separationId: 4 }, 'Undo this separation'],
    [PAIR, { of: 'pair', proposalId: 51 }, 'Take back this answer'],
    [SERIES, { of: 'series', answerLogId: 5 }, 'Take back this answer'],
    [KEPT_OUT, { of: 'keep-out', membershipId: 7101, keptOutLogId: 6, arrival: false }, 'Put it back'],
    [TAKEN_OUT, { of: 'keep-out', membershipId: 7101, keptOutLogId: 7, arrival: false }, 'Put it back'],
    [ARRIVAL, { of: 'keep-out', membershipId: 7101, keptOutLogId: 7, arrival: true }, 'Put it back and publish'],
    [REJECTED, { of: 'rejection', regionId: 310 }, 'Unreject'],
    [TURNED_DOWN, { of: 'contents', membershipId: 7101, recordIds: [31], treasureIds: [88, 89] }, 'Ask again'],
    [DROPPED, { of: 'listing' }, 'Take the verdict back'],
  ])('answers $action with its own act and words', (entry, act, label) => {
    const [found, ...rest] = takeBacksOf(entry, [entry], PLACE);
    expect(found).toEqual(act);
    expect(rest).toEqual([]);
    expect(takeBackLabel(found)).toBe(label);
    // The trail, with the row alone, offers the same words.
    expect(offeredLabels(entry, PLACE)).toEqual([label]);
  });

  it('offers nothing on a row about an entry since merged into the place', () => {
    for (const entry of [PAIR, SERIES, KEPT_OUT, ITEMS, REJECTED, TURNED_DOWN, DROPPED]) {
      const folded = { ...entry, folded_id: 9701 };
      expect(takeBacksOf(folded, [folded], PLACE)).toEqual([]);
    }
  });

  it('offers nothing on the trail where the act alone says nothing takes it back', () => {
    // The merge's other place, a pair whose answer was the merge, a curator's own refusal of a candidate.
    expect(offeredLabels(MERGED, 9701)).toEqual([]);
    expect(offeredLabels(row(8, 'merge_proposal_answered', { proposalId: 51, answer: 'one' }), PLACE)).toEqual([]);
    expect(offeredLabels(row(9, 'series_question_answered', { answer: 'same_place' }), PLACE)).toEqual([]);
    expect(offeredLabels(row(10, 'component_items_answered', { accepted: [], refused: [{ recordId: 502, item: 'Q98503' }] }), PLACE)).toEqual([]);
    // A rule's refusal confirmed: putting the place back goes against the rule, and says why on the card.
    expect(offeredLabels(row(11, 'admission_confirmed', { pinned: true }), PLACE)).toEqual([]);
    // A rejection whose region is deleted, one kind's listing ended, works turned down before the log named them.
    expect(offeredLabels({ ...REJECTED, region_id: null }, PLACE)).toEqual([]);
    expect(offeredLabels(row(11, 'marked_former', { takenOutOfKind: false }), PLACE)).toEqual([]);
    expect(offeredLabels(row(11, 'contents_refused', { locations: 0, treasureLinks: 3, refusedRecordIds: [] }), PLACE)).toEqual([]);
    expect(offeredLabels(row(11, 'edited', { name: { old: 'a', new: 'b' } }), PLACE)).toEqual([]);
  });
});

describe('an act that stands until a later one on the same thing', () => {
  it('leaves a rejection standing after another region’s', () => {
    const elsewhere = row(20, 'unrejected', {}, { region_id: 311 });
    expect(takeBacksOf(REJECTED, [elsewhere, REJECTED], PLACE)).toEqual([{ of: 'rejection', regionId: 310 }]);
  });

  it('asks again only about what no later act has answered', () => {
    const some = row(20, 'contents_unrefused', { recordIds: [31], treasureIds: [88] }, { membership_id: 7101 });
    expect(takeBacksOf(TURNED_DOWN, [some, TURNED_DOWN], PLACE)).toEqual([
      { of: 'contents', membershipId: 7101, recordIds: [], treasureIds: [89] },
    ]);
    // Turned down once more since: that act is the one to take back.
    const again = row(21, 'contents_refused', { locations: 0, treasureLinks: 1, refusedRecordIds: [], refusedTreasureIds: [89] });
    expect(takeBacksOf(TURNED_DOWN, [again, some, TURNED_DOWN], PLACE)).toEqual([]);
  });

  it('leaves the listing’s verdict standing after one kind’s', () => {
    const oneKind = row(20, 'marked_former', { takenOutOfKind: false }, { membership_id: 7101 });
    expect(takeBacksOf(DROPPED, [oneKind, DROPPED], PLACE)).toEqual([{ of: 'listing' }]);
  });
});

/** One field an edit changed, by default one nobody held before it. */
const change = (old: unknown, left: unknown, before = false, after = true) => ({ old, new: left, pinned: { before, after } });
const RENAMED = row(30, 'edited', { name: change('Bulguksa', 'Bulguksa Temple') });

describe('an edit whose old values its row puts back', () => {
  it.each([
    [RENAMED, 'Restore the old name'],
    [row(30, 'edited', { 'metadata.website': change(null, 'https://bulguksa.or.kr') }), 'Remove the website'],
    [row(30, 'edited', { name: change('A', 'B'), address: change('C', 'D') }), 'Restore the old values'],
    [row(30, 'location_edited', { placeId: 9886, location: change({ lon: 1, lat: 2 }, { lon: 3, lat: 4 }) }), 'Restore the old coordinates'],
    [row(30, 'work_edited', { treasureId: 88, artists: change(['Jan'], ['Hubert']) }), 'Restore the old attribution'],
  ])('offers it by what it does', (entry, label) => {
    expect(takeBacksOf(entry, [entry], PLACE).map(takeBackLabel)).toEqual([label]);
    expect(offeredLabels(entry, PLACE)).toEqual([label]);
  });

  it('offers it no more once a later act left another value, on the same place or work alone', () => {
    const offered = (later: CurationLogEntry) => takeBacksOf(RENAMED, [later, RENAMED], PLACE).length;
    expect(offered(row(31, 'edited', { name: change('Bulguksa Temple', 'Bulguk-sa', true) }))).toBe(0);
    expect(offered(row(31, 'location_edited', { placeId: PLACE, name: change('Bulguksa Temple', 'Bulguk-sa', true) }))).toBe(0);
    expect(offered(row(31, 'accepted_source', { fields: [{ field: 'name', applied: 'Bulguksa Temple' }] }))).toBe(0);
    // Put back together with a fact no row restores: the name still stands as the first edit left it.
    expect(offered(row(31, 'edited', { name: change('Bulguk-sa', 'Bulguksa Temple', true), type: { old: 'temple', new: 'monastery' } }))).toBe(1);
    // Another field, a part's name, a work's name and an entry since merged in leave the place's name alone.
    expect(offered(row(31, 'edited', { address: change(null, 'Bulguk-ro 385') }))).toBe(1);
    expect(offered(row(31, 'location_edited', { placeId: 9886, name: change('a', 'b') }))).toBe(1);
    expect(offered(row(31, 'work_edited', { treasureId: 88, name: change('a', 'b') }))).toBe(1);
    expect(offered(row(31, 'edited', { name: change('a', 'b') }, { folded_id: 9701 }))).toBe(1);
  });

  it('offers it again once the later edit is itself taken back', () => {
    const second = row(31, 'edited', { name: change('Bulguksa Temple', 'Bulguk-sa', true) });
    const undone = row(32, 'edited', { name: change('Bulguk-sa', 'Bulguksa Temple', true), restores: { logId: 31 } });
    expect(takeBacksOf(RENAMED, [undone, second, RENAMED], PLACE)).toHaveLength(1);
    expect(takeBacksOf(second, [undone, second, RENAMED], PLACE)).toEqual([]);
  });

  it.each([
    [{ name: { old: 'a', new: 'b' } }, 'This edit was made before old values could be restored. There.'],
    [{ name: change(null, 'b') }, 'The old name was empty, so it cannot be restored.'],
    [{ location: change(null, { lon: 1, lat: 2 }) }, 'There were no old coordinates to restore.'],
    [{ made: change({ year: -100, circa: true }, { year: -100, circa: false }) }, 'The old date was approximate, and only an exact date can be restored.'],
    [{ 'heritage.criteria': { old: ['(i)'], new: [] } }, 'There.'],
  ])('says why one has no button', (details, line) => {
    const entry = row(30, 'edited', details);
    expect(offeredLabels(entry, PLACE)).toEqual([]);
    expect(editNote(entry, 'There.')).toBe(line);
  });

  it('says nothing of an edit with a button, nor of another act', () => {
    expect(editNote(RENAMED, 'There.')).toBeNull();
    expect(editNote(MERGED, 'There.')).toBeNull();
  });
});

describe('a work a curator placed', () => {
  it('is taken off its place, until a later act on the same work', () => {
    const other = row(20, 'work_taken_off', { workId: 89 });
    expect(takeBacksOf(PLACED, [other, PLACED], PLACE)).toEqual([{ of: 'work', logId: PLACED.id }]);
    expect(takeBacksOf(PLACED, [other, PLACED], PLACE).map(takeBackLabel)).toEqual(['Take off']);
    expect(takeBacksOf(PLACED, [row(21, 'work_taken_off', { workId: 88 }), PLACED], PLACE)).toEqual([]);
  });
});

describe('why a row has nothing left to take back', () => {
  it.each([
    [MERGED, row(20, 'merge_undone', { mergeId: 12 }), 'Undone'],
    [SEPARATED, row(20, 'merged', { separationId: 4, survivorId: PLACE, foldedId: 9702 }), 'Undone'],
    [ITEMS, row(20, 'component_item_taken_back', { recordId: 501, item: 'Q98501' }), 'Taken back'],
    [PAIR, row(20, 'merge_proposal_answered', { proposalId: 51, answer: 'part_of' }), 'Answered again'],
    [PAIR, row(20, 'merge_proposal_taken_back', { proposalId: 51, answer: 'two' }), 'Taken back'],
    [SERIES, row(20, 'series_question_taken_back', { answer: 'not_series' }), 'Taken back'],
    [KEPT_OUT, row(20, 'admission_overridden', {}, { membership_id: 7101 }), 'Put back'],
    [ARRIVAL, row(20, 'admission_overridden', {}, { membership_id: 7101 }), 'Put back'],
    [REJECTED, row(20, 'unrejected', {}, { region_id: 310 }), 'Unrejected'],
    [REJECTED, row(20, 'rejected', {}, { region_id: 310 }), 'Rejected again'],
    [REJECTED, row(20, 'removed_from_region', {}, { region_id: 310 }), 'Removed from region'],
    [TURNED_DOWN, row(20, 'contents_unrefused', { recordIds: [31], treasureIds: [88, 89] }), 'Asked again'],
    [DROPPED, row(20, 'state_restored', { membership: { old: 'former', new: 'present' } }), 'Verdict taken back'],
    [PLACED, row(20, 'work_taken_off', { workId: 88 }), 'Taken off'],
    [PLACED, row(20, 'work_placed', { workId: 88 }), 'Added again'],
    [KEPT_OUT, row(20, 'separated', { separationId: 9 }, { membership_id: 7101 }), 'Separated'],
    [KEPT_OUT, row(20, 'merged', { mergeId: 30, survivorId: 1, foldedId: PLACE }), 'Merged into another place'],
  ])('names the act that settled $action', (entry, later, did) => {
    expect(whySettled(entry, [later, entry], PLACE)).toBe(`${did} by Anna on ${day}.`);
  });

  it('names the newest of several, and never an act on another thing', () => {
    const again = row(20, 'merge_proposal_answered', { proposalId: 51, answer: 'part_of' });
    const back = row(21, 'merge_proposal_taken_back', { proposalId: 51, answer: 'part_of' }, { curator_name: null });
    const other = row(22, 'merge_proposal_answered', { proposalId: 52, answer: 'two' });
    expect(whySettled(PAIR, [other, back, again, PAIR], PLACE)).toBe(`Taken back by a curator on ${day}.`);
    expect(whySettled(KEPT_OUT, [row(23, 'admission_overridden', {}, { membership_id: 7102 }), KEPT_OUT], PLACE))
      .toBe('It can no longer be taken back here.');
  });

  it('says of a keep-out the server no longer takes back that it cannot be, never that somebody did', () => {
    const unnamed = { ...KEPT_OUT, takeable: false, membership_id: null };
    expect(takeBacksOf(unnamed, [unnamed], PLACE)).toEqual([]);
    expect(whySettled(unnamed, [unnamed], PLACE)).toBe('It can no longer be taken back here.');
  });

  it('names a run and the catalogue as themselves', () => {
    const run = row(20, 'admission_changed', {}, { membership_id: 7101, curator_name: null });
    expect(whySettled(KEPT_OUT, [run, KEPT_OUT], PLACE)).toBe(`Turned down again by a run on ${day}.`);
    const list = row(20, 'merge_proposal_answered', { proposalId: 51, answer: 'two', catalogue: 'world-heritage-list' }, { curator_name: null });
    expect(whySettled(PAIR, [list, PAIR], PLACE)).toBe(`Answered again by the catalogue on ${day}.`);
  });
});
