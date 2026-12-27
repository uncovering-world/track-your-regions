import { describe, expect, it } from 'vitest';
import { restorableEdit, restoreLabel } from './editTakeBack.js';

const HELD = { before: true, after: true };
const FIRST = { before: false, after: true };
const change = (old: unknown, next: unknown, pinned: unknown = FIRST) => ({ old, new: next, pinned });
const labelOf = (details: Record<string, unknown>, action = 'edited') => {
  const { fields } = restorableEdit(action, details);
  return fields && restoreLabel(fields);
};

describe('the button of an edit whose old value can go back (#958)', () => {
  it.each([
    ['Restore the old name', { name: change('Bulguksa', 'Bulguksa Temple') }],
    ['Remove the website', { 'metadata.website': change(null, 'https://bulguksa.or.kr/') }],
    ['Restore the old picture', { image_url: change('a.jpg', 'b.jpg'), 'metadata.imageCredit': { old: null, new: null } }],
    ['Restore the old description', { description: change('a', 'b'), 'metadata.descriptionAdaptedFrom': change(null, 'unesco') }],
    ['Restore the old values', { name: change('a', 'b'), address: change('c', 'd'), heldSettled: [] }],
  ])('reads "%s"', (label, details) => { expect(labelOf(details)).toBe(label); });

  it('says a point and a work\'s date in their own words', () => {
    expect(labelOf({ placeId: 7, location: change({ lon: 129.3, lat: 35.8 }, { lon: 129, lat: 35 }) }, 'location_edited')).toBe('Restore the old coordinates');
    expect(labelOf({ treasureId: 7, made: change({ year: 1503, month: null, day: null, span: null, circa: false }, null) }, 'work_edited')).toBe('Restore the old date');
  });

  it('hands over the makers held by attribution', () => {
    const artists = { ...change(['A', 'B'], ['A'], HELD), attributed: { old: ['B'], new: [] } };
    expect(restorableEdit('work_edited', { treasureId: 7, artists }).fields)
      .toEqual([{ field: 'artists', old: ['A', 'B'], left: ['A'], pinned: HELD, attributed: { old: ['B'], left: [] } }]);
  });
});

describe('an edit with no button says why', () => {
  it.each([
    ['other', 'edited', { groupCertification: { certified: true, members: [1] } }],
    ['other', 'edited', { 'heritage.criteria': { old: [], new: ['i'] } }],
    ['other', 'edited', { name: change('a', 'b'), makers: { old: null, new: [] } }],
    ['other', 'published', { name: change('a', 'b') }],
    ['other', 'edited', null],
    ['unmarked', 'edited', { name: { old: 'a', new: 'b' } }],
    ['no-name', 'location_edited', { placeId: 7, name: change(null, 'b') }],
    ['no-point', 'location_edited', { placeId: 7, location: change({ lon: null, lat: null }, { lon: 1, lat: 1 }) }],
    ['approximate', 'work_edited', { treasureId: 7, made: change({ year: 1494, month: null, day: null, span: null, circa: true }, null) }],
    ['approximate', 'work_edited', { treasureId: 7, made: change({ year: 1494, until: { year: 1500, span: 'decade' } }, null) }],
  ])('%s', (why, action, details) => { expect(restorableEdit(action, details)).toEqual({ fields: null, why }); });
});
