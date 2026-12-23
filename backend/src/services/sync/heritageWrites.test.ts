import { describe, expect, it } from 'vitest';
import { withFiled } from './gate.js';
import type { HeldHeritage, HeritagePeriod, StoredStay } from '../../db/heritageWriter.js';
import type { StoredListing } from '../../db/listingWriter.js';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import { decideHeritage, siteStays, staysOf, type HeritageReading } from './heritageWrites.js';

const day = (year: number, month: number | null = null, dayOf: number | null = null, statement: string | null = null): SourcedDate => ({
  year, month, day: dayOf, span: null, circa: false, property: statement ? 'P580' : null, statement,
});
const run = (period: HeritagePeriod): StoredStay => ({ ...period, sourceId: 1, decidedBy: null });
const open = (from: SourcedDate | null): HeritagePeriod => ({ from, ended: false, until: null });
const closed = (from: SourcedDate | null, until: SourcedDate | null): HeritagePeriod => ({ from, ended: true, until });
const listing = (from: SourcedDate | null, until: SourcedDate | null = null, ending: StoredListing['ending'] = null): StoredListing => ({
  from, ended: until !== null || ending !== null, until, ending, sourceId: 1, decidedBy: null,
});
const nothing: HeldHeritage = { inscription: null, stays: [], listings: [] };
const ungated = { gated: false, held: false, claimed: [] };
const gatedHeld = { gated: true, held: true, claimed: [] };

/** What UNESCO's dataset reads of a listed site, inscribed in `year`. */
const reading = (year: number, extra: Partial<HeritageReading> = {}): HeritageReading => ({
  criteria: null, areaHa: null, listing: { from: day(year), ended: false, until: null, ending: null }, openStay: null, stated: null, ...extra,
});

describe('what the run writes of an inscription', () => {
  it('writes the criteria and the area past the gate, since no reader is shown either (ADR-0139)', () => {
    // The Danube Limes, inscribed 2021 under (ii)(iii)(iv), 821.748 ha.
    const decision = decideHeritage(nothing, reading(2021, { criteria: ['(ii)', '(iii)', '(iv)'], areaHa: 821.748 }), gatedHeld);
    expect(decision.inscription).toEqual({ criteria: ['(ii)', '(iii)', '(iv)'], areaHa: 821.748 });
    expect(decision.held.map((c) => c.field)).not.toContain('heritage.criteria');
    expect(decision.written.find((c) => c.field === 'heritage.area')?.passedTheGate).toBe('unseen');
  });

  it('files an area re-taken within a tenth as remeasured, and a jump as unseen', () => {
    const stored: HeldHeritage = { ...nothing, inscription: { criteria: null, areaHa: 821.74 } };
    expect(decideHeritage(stored, reading(2021, { areaHa: 821.75 }), ungated).written
      .find((c) => c.field === 'heritage.area')?.passedTheGate).toBe('remeasured');
    // Kathmandu Valley's boundary redrawn in 2006: 665 ha to a larger core zone.
    const kathmandu: HeldHeritage = { ...nothing, inscription: { criteria: null, areaHa: 665 } };
    expect(decideHeritage(kathmandu, reading(1979, { areaHa: 1500 }), ungated).written
      .find((c) => c.field === 'heritage.area')?.passedTheGate).toBe('unseen');
  });

  it('leaves a field a curator claimed as it stands, and asks about the reading instead', () => {
    // A curator who restored Seville's (vi), which whc001 leaves out.
    const stored: HeldHeritage = { ...nothing, inscription: { criteria: ['(i)', '(ii)', '(iii)', '(vi)'], areaHa: 12 } };
    const decision = decideHeritage(stored, reading(1987, { criteria: ['(i)', '(ii)', '(iii)'], areaHa: 12, stated: [] }),
      { ...ungated, claimed: ['heritage.criteria'] });
    expect(decision.inscription).toBeUndefined();
    expect(decision.written).toEqual(expect.not.arrayContaining([expect.objectContaining({ field: 'heritage.criteria' })]));
    expect(decision.claimed).toEqual([{
      field: 'heritage.criteria', old: ['(i)', '(ii)', '(iii)', '(vi)'], new: ['(i)', '(ii)', '(iii)'],
      significance: 'minor', curatedConflict: true, held: false,
    }]);
  });

  it('asks nothing of a claimed field the run reads as the curator set it', () => {
    const stored: HeldHeritage = { ...nothing, inscription: { criteria: ['(i)', '(ii)', '(iii)', '(vi)'], areaHa: 12 } };
    const decision = decideHeritage(stored, reading(1987, { criteria: ['(i)', '(ii)', '(iii)', '(vi)'], areaHa: 12, stated: [] }),
      { ...ungated, claimed: ['heritage.criteria'] });
    expect(decision.claimed).toEqual([]);
  });

  it('asks about a claimed area the run reads otherwise, and writes the unclaimed criteria beside it', () => {
    // The Struve Geodetic Arc: the dataset's 0.0 is read as none, against an area a curator gave.
    const struve: HeldHeritage = { ...nothing, inscription: { criteria: ['(ii)', '(iv)'], areaHa: 2.1 } };
    const decision = decideHeritage(struve, reading(2005, { criteria: ['(ii)', '(iii)', '(iv)'], areaHa: null, stated: [] }),
      { ...ungated, claimed: ['heritage.area'] });
    expect(decision.claimed.map((c) => [c.field, c.old, c.new])).toEqual([['heritage.area', 2.1, null]]);
    expect(decision.inscription).toEqual({ criteria: ['(ii)', '(iii)', '(iv)'], areaHa: 2.1 });
  });

  it('keeps a stored (vi) when the run did not read the site\'s items, while the other nine still agree', () => {
    // Seville, (i)(ii)(iii)(vi) as stored, read by a run with no built subset as the dataset's (i)(ii)(iii).
    const seville: HeldHeritage = { ...nothing, inscription: { criteria: ['(i)', '(ii)', '(iii)', '(vi)'], areaHa: 12 } };
    const unread = decideHeritage(seville, reading(1987, { criteria: ['(i)', '(ii)', '(iii)'], areaHa: 12 }), ungated);
    expect(unread.inscription).toBeUndefined();
    expect(unread.written.filter((c) => c.field === 'heritage.criteria')).toEqual([]);
    // The Hiroshima Peace Memorial, (vi) alone, which the dataset reads as none.
    const hiroshima: HeldHeritage = { ...nothing, inscription: { criteria: ['(vi)'], areaHa: 0.4 } };
    expect(decideHeritage(hiroshima, reading(1996, { areaHa: 0.4 }), ungated).inscription).toBeUndefined();
    // Read, and no longer stated: the run takes the (vi) away.
    expect(decideHeritage(seville, reading(1987, { criteria: ['(i)', '(ii)', '(iii)'], areaHa: 12, stated: [] }), ungated)
      .inscription).toEqual({ criteria: ['(i)', '(ii)', '(iii)'], areaHa: 12 });
    // Unread, but the dataset's nine moved: the stored (vi) no longer stands on them.
    expect(decideHeritage(seville, reading(1987, { criteria: ['(i)', '(ii)', '(iv)'], areaHa: 12 }), ungated)
      .inscription).toEqual({ criteria: ['(i)', '(ii)', '(iv)'], areaHa: 12 });
  });
});

describe('the listing the run proposes', () => {
  it('fills in a first listing, which passes the gate as a first date', () => {
    const decision = decideHeritage(nothing, reading(1996), gatedHeld);
    expect(decision.listings).toEqual([expect.objectContaining({ from: day(1996), ended: false })]);
    expect(decision.written.find((c) => c.field === 'heritage.listing')?.passedTheGate).toBe('first-date');
  });

  it('never ends a listing: the list\'s silence is a curator\'s question', () => {
    const stored: HeldHeritage = { ...nothing, listings: [listing(day(1996))] };
    expect(decideHeritage(stored, reading(1996), ungated).listings).toBeUndefined();
  });

  it('opens the last listing again where the list names a site a curator ended, whatever the gate (ADR-0020)', () => {
    const stored: HeldHeritage = { ...nothing, listings: [{ ...listing(day(1996), day(2024), 'delisted'), sourceId: CURATOR_SOURCE_ID, decidedBy: 7 }] };
    const decision = decideHeritage(stored, reading(1996), gatedHeld);
    expect(decision.listings).toEqual([expect.objectContaining({ ended: false, until: null, ending: null, sourceId: 1 })]);
    expect(decision.held).toEqual([]);
  });

  it('takes in a delisted site with its listing ended on the day Wikidata gives', () => {
    // Liverpool – Maritime Mercantile City, 2004 to 21 July 2021.
    const delisted = reading(2004, { listing: { from: day(2004), ended: true, until: day(2021, 7, 21), ending: 'delisted' } });
    expect(decideHeritage(nothing, delisted, ungated).listings)
      .toEqual([expect.objectContaining({ ended: true, until: day(2021, 7, 21), ending: 'delisted' })]);
  });
});

describe('a delisted site taken in again', () => {
  const liverpool = (until: SourcedDate, from = day(2004)) =>
    reading(2004, { listing: { from, ended: true, until, ending: 'delisted' }, stated: [open(day(2012))] });

  it('writes nothing where the record holds what Wikidata says: the record is matched, not made again', () => {
    const stored: HeldHeritage = {
      ...nothing,
      listings: [listing(day(2004), day(2021, 7, 21), 'delisted')],
      stays: [run(closed(day(2012), day(2021, 7, 21)))],
    };
    const decision = decideHeritage(stored, liverpool(day(2021, 7, 21)), ungated);
    expect(decision.listings).toBeUndefined();
    expect(decision.stays).toBeUndefined();
    expect(decision.written.map((c) => c.field)).not.toContain('heritage.listing');
  });

  it('dates the undated end migration 272 gave a site held as former, as its first dates', () => {
    const stored: HeldHeritage = { ...nothing, listings: [listing(null, null, 'delisted')] };
    const decision = decideHeritage(stored, liverpool(day(2021, 7, 21)), gatedHeld);
    expect(decision.listings).toEqual([expect.objectContaining({ from: day(2004), until: day(2021, 7, 21), ending: 'delisted' })]);
    expect(decision.written.find((c) => c.field === 'heritage.listing')?.passedTheGate).toBe('first-date');
  });

  it('leaves an undated end a curator decided as they left it', () => {
    const stored: HeldHeritage = { ...nothing, listings: [{ ...listing(null, null, 'delisted'), sourceId: CURATOR_SOURCE_ID, decidedBy: 7 }] };
    expect(decideHeritage(stored, liverpool(day(2021, 7, 21)), gatedHeld).listings).toBeUndefined();
  });

  it('never proposes again a listing end a curator decided, whatever day Wikidata now gives', () => {
    const theirs: StoredListing = { ...listing(day(2004), day(2021, 7, 21), 'delisted'), sourceId: CURATOR_SOURCE_ID, decidedBy: 7 };
    const decision = decideHeritage({ ...nothing, listings: [theirs] }, liverpool(day(2021, 7, 20)), gatedHeld);
    expect(decision.listings).toBeUndefined();
    expect(decision.held.map((c) => c.field)).not.toContain('heritage.listing');
  });

  it('keeps the end when Wikidata restates the start (statements-055): still delisted on 21 July 2021', () => {
    const stored: HeldHeritage = { ...nothing, listings: [listing(day(2004), day(2021, 7, 21), 'delisted')] };
    expect(decideHeritage(stored, liverpool(day(2021, 7, 21), day(2004, 6)), ungated).listings).toBeUndefined();
  });
});

describe('the danger stays the run proposes', () => {
  it('opens a stay from the year the dataset gives, and holds a new one on a gated source', () => {
    // The Ancient City of Aleppo, "Y 2013", on a record the run wrote before.
    const aleppo = reading(1986, { openStay: open(day(2013)) });
    const written: HeldHeritage = { ...nothing, inscription: { criteria: ['(iii)', '(iv)'], areaHa: 364 } };
    expect(decideHeritage(written, aleppo, ungated).stays).toEqual([run(open(day(2013)))]);
    const held = decideHeritage(written, aleppo, gatedHeld);
    expect(held.stays).toBeUndefined();
    expect(held.held.map((c) => c.field)).toEqual(['heritage.danger']);
  });

  it('writes the stays of a record this model never wrote as a first date, whatever the gate', () => {
    // Aleppo on the first run after migration 269: its badge must not wait for a curator.
    const decision = decideHeritage(nothing, reading(1986, { openStay: open(day(2013)) }), gatedHeld);
    expect(decision.stays).toEqual([run(open(day(2013)))]);
    expect(decision.held).toEqual([]);
    expect(decision.written.find((c) => c.field === 'heritage.danger')?.passedTheGate).toBe('first-date');
  });

  it('adds a past stay Wikidata states beside none open', () => {
    // Cologne Cathedral, July 2004 to July 2006.
    const stay = closed(day(2004, 7, null, 'Q4176$1'), day(2006, 7));
    expect(decideHeritage(nothing, reading(1996, { stated: [stay] }), ungated).stays).toEqual([run(stay)]);
  });

  it('keeps an ended stay the record holds that Wikidata no longer states', () => {
    // The Simien Mountains, 1996 to 2017.
    const simien = run(closed(day(1996), day(2017)));
    expect(staysOf(reading(1978, { stated: [] }), [simien])).toEqual([simien]);
  });

  it('closes a stay Wikidata leaves open on a delisted site, on the day of the delisting', () => {
    // Liverpool's stay, open in Wikidata since 2012.
    const delisted = reading(2004, {
      listing: { from: day(2004), ended: true, until: day(2021, 7, 21), ending: 'delisted' }, stated: [open(day(2012))],
    });
    expect(staysOf(delisted, [])).toEqual([run(closed(day(2012), day(2021, 7, 21)))]);
  });

  it('closes a stored open stay the dataset no longer gives at a date not known', () => {
    const stored = run(open(day(2013)));
    expect(staysOf(reading(1986), [stored])).toEqual([run(closed(day(2013), null))]);
  });

  it('leaves a curator\'s stay standing and proposes none that overlaps it', () => {
    const theirs: StoredStay = { ...closed(day(2004), day(2006)), sourceId: CURATOR_SOURCE_ID, decidedBy: 7 };
    const decision = decideHeritage({ ...nothing, stays: [theirs] }, reading(1996, { stated: [closed(day(2005), day(2006))] }), ungated);
    expect(decision.stays).toBeUndefined();
  });

  it('asks nothing where only the curator holds a stay UNESCO does not state: Cologne Cathedral, 2004 to 2006', () => {
    const theirs: StoredStay = { ...closed(day(2004, 7), day(2006, 7)), sourceId: CURATOR_SOURCE_ID, decidedBy: 7 };
    const decision = decideHeritage(
      { ...nothing, inscription: { criteria: ['(i)', '(ii)', '(iv)'], areaHa: null }, stays: [theirs] },
      reading(1996, { criteria: ['(i)', '(ii)', '(iv)'], stated: [] }), { ...ungated, claimed: ['heritage.danger'] },
    );
    expect(decision.claimed).toEqual([]);
    expect(decision.stays).toBeUndefined();
  });

  it('asks about a stay UNESCO states that the curator moved: Aleppo\'s open stay, 2013 read against 2012', () => {
    const theirs: StoredStay = { ...open(day(2012)), sourceId: CURATOR_SOURCE_ID, decidedBy: 7 };
    const decision = decideHeritage(
      { ...nothing, inscription: { criteria: ['(iii)', '(iv)'], areaHa: 364 }, stays: [theirs] },
      reading(1986, { criteria: ['(iii)', '(iv)'], areaHa: 364, openStay: open(day(2013)), stated: [] }),
      { ...ungated, claimed: ['heritage.danger'] },
    );
    expect(decision.stays).toBeUndefined();
    expect(decision.claimed.map((c) => [c.field, c.old, c.new])).toEqual([[
      'heritage.danger', [{ from: day(2012), ended: false, until: null }], [{ from: day(2013), ended: false, until: null }],
    ]]);
    expect(decision.claimed[0].significance).toBe('major');
  });

  it('asks about an open stay a curator confirmed once UNESCO takes the site off: *In Danger* would stay for good', () => {
    const theirs: StoredStay = { ...open(day(2013)), sourceId: CURATOR_SOURCE_ID, decidedBy: 7 };
    const read = (openStay: HeritagePeriod | null) => decideHeritage(
      { ...nothing, inscription: { criteria: ['(iii)', '(iv)'], areaHa: 364 }, stays: [theirs] },
      reading(1986, { criteria: ['(iii)', '(iv)'], areaHa: 364, openStay, stated: [] }), { ...ungated, claimed: ['heritage.danger'] },
    );
    expect(read(open(day(2013))).claimed).toEqual([]);
    const taken = read(null);
    expect(taken.stays).toBeUndefined();
    expect(taken.claimed.map((c) => [c.field, c.new])).toEqual([['heritage.danger', [{ from: day(2013), ended: true, until: null }]]]);
  });

  it('proposes no end before the start of a stay a curator dated after the delisting', () => {
    // Liverpool left the List on 21 July 2021; a curator says it is in danger since 2024.
    const theirs: StoredStay = { ...open(day(2024)), sourceId: CURATOR_SOURCE_ID, decidedBy: 7 };
    const delisted = reading(2004, { listing: { from: day(2004), ended: true, until: day(2021, 7, 21), ending: 'delisted' }, stated: [] });
    const asked = (stay: StoredStay) => decideHeritage({ ...nothing, stays: [stay] }, delisted, { ...ungated, claimed: ['heritage.danger'] })
      .claimed.map((c) => c.new);
    expect(asked(theirs)).toEqual([[closed(day(2024), null)]]);
    expect(asked({ ...theirs, from: day(2012) })).toEqual([[closed(day(2012), day(2021, 7, 21))]]);
  });

  it('leaves UNESCO\'s stays beside a curator\'s that overlaps none of them (statements-107)', () => {
    // A site in danger 1991 to 1998 by UNESCO's word, and 2012 to 2014 by a curator's.
    const theirs: StoredStay = { ...closed(day(2012), day(2014)), sourceId: CURATOR_SOURCE_ID, decidedBy: 7 };
    const unesco = run(closed(day(1991), day(1998)));
    const decision = decideHeritage({ ...nothing, stays: [theirs] }, reading(1986, { stated: [closed(day(1991), day(1998))] }), ungated);
    expect(decision.stays).toEqual([unesco, theirs]);
  });

  it('lets an undated stay give way to a dated one: the Bamiyan Valley\'s item beside the Buddhas\' stay from 2003', () => {
    expect(siteStays([open(null), open(day(2003))])).toEqual([open(day(2003))]);
  });

  it('reads one stay where four components state it alike: the Medieval Monuments in Kosovo, since 2006', () => {
    expect(siteStays([open(day(2006)), open(day(2006)), open(day(2006)), open(day(2006))])).toEqual([open(day(2006))]);
  });

  it('fuses overlapping stays from the earlier start to the later end: site 144\'s 2004 to 2014 and 2004 to 2015', () => {
    expect(siteStays([closed(day(2004), day(2014)), closed(day(2004), day(2015))])).toEqual([closed(day(2004), day(2015))]);
  });

  it('keeps a fused stay open where either statement leaves it open, and its end unknown where either end is', () => {
    // One component states 2003 to 2010, another a stay open since 2004: the site's stay is still open.
    expect(siteStays([closed(day(2003), day(2010)), open(day(2004))])).toEqual([open(day(2003))]);
    expect(siteStays([closed(day(2003), day(2010)), closed(day(2004), null)])).toEqual([closed(day(2003), null)]);
  });

  it('closes a delisted site\'s stay on the day the record\'s listing ended, not a later reading of it', () => {
    // Liverpool's listing ended 21 July 2021 in the record; a later reading says 22 July.
    const kept: HeldHeritage = {
      ...nothing,
      inscription: { criteria: null, areaHa: 136 },
      listings: [listing(day(2004), day(2021, 7, 21), 'delisted')],
      stays: [run(closed(day(2012), day(2021, 7, 21)))],
    };
    const later = reading(2004, {
      listing: { from: day(2004), ended: true, until: day(2021, 7, 22), ending: 'delisted' }, stated: [open(day(2012))],
    });
    const decision = decideHeritage(kept, later, ungated);
    expect(decision.stays).toBeUndefined();
    expect(decision.listings).toBeUndefined();
  });

  it('fuses two statements of one stay into one', () => {
    // A stay stated on the site's item and on one of its components.
    expect(siteStays([closed(day(2003), day(2010)), closed(day(2004), day(2010, 5))])).toHaveLength(1);
  });

  it('asks nothing where Wikidata restates a stay with the same dates in a new statement', () => {
    // Cologne Cathedral's 2004–2006, its statement replaced by one giving the same years.
    const written: HeldHeritage = {
      ...nothing, inscription: { criteria: null, areaHa: null }, listings: [listing(day(1996))],
      stays: [run(closed(day(2004, null, null, 'Q4176$old'), day(2006, null, null, 'Q4176$old')))],
    };
    const decision = decideHeritage(written, reading(1996, { stated: [closed(day(2004, null, null, 'Q4176$new'), day(2006, null, null, 'Q4176$new'))] }), gatedHeld);
    expect(decision.held).toEqual([]);
    expect(decision.written.filter((c) => c.field === 'heritage.danger')).toEqual([]);
  });

  it('keeps a group one stay when a merged end is not known and a later stay overlaps the group', () => {
    const fused = siteStays([closed(day(2003), day(2010)), closed(day(2004), null), closed(day(2005), day(2006))]);
    expect(fused).toEqual([{ from: day(2003), ended: true, until: null }]);
    // Disjoint stays stay apart.
    expect(siteStays([closed(day(2003), day(2004)), closed(day(2008), day(2010))])).toHaveLength(2);
  });
});

describe('the change set a run files', () => {
  const none = { changeType: 'unchanged' as const, changedFields: [], significance: null, curatedConflicts: [], heldFields: [] };

  it('keeps a row whose only heritage change was held unchanged, and carries the held change', () => {
    const written: HeldHeritage = { ...nothing, inscription: { criteria: null, areaHa: null }, listings: [listing(day(1996))] };
    const decision = decideHeritage(written, reading(1996, { openStay: open(day(2004)) }), gatedHeld);
    const changeSet = withFiled(none, decision);
    expect(changeSet.changeType).toBe('unchanged');
    expect(changeSet.heldFields.map((c) => c.field)).toEqual(['heritage.danger']);
  });

  it('files a reading against a claim as a conflict, and leaves the row unchanged', () => {
    const seville: HeldHeritage = { ...nothing, inscription: { criteria: ['(i)', '(ii)', '(iii)', '(vi)'], areaHa: 12 }, listings: [listing(day(1987))] };
    const decision = decideHeritage(seville, reading(1987, { criteria: ['(i)', '(ii)', '(iii)'], areaHa: 12, stated: [] }),
      { ...ungated, claimed: ['heritage.criteria'] });
    const changeSet = withFiled(none, decision);
    expect(changeSet.changeType).toBe('unchanged');
    expect(changeSet.curatedConflicts.map((c) => c.field)).toEqual(['heritage.criteria']);
    expect(changeSet.significance).toBe('minor');
  });

  it('makes a row updated where a heritage change was written, and leaves a created one created', () => {
    const decision = decideHeritage(nothing, reading(2021, { areaHa: 821.748 }), ungated);
    expect(withFiled(none, decision).changeType).toBe('updated');
    expect(withFiled({ ...none, changeType: 'created' }, decision).changeType).toBe('created');
  });
});
