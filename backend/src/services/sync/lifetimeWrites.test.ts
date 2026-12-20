import { describe, expect, it } from 'vitest';
import type { HeldPeriods, RecordPeriods, SourcedDate, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import {
  datedEndOf, decideLifetime, holdsTheView, MEMBERSHIP_STOOD_FIELD, withLifetimeChanges, type LifetimeGate,
} from './lifetimeWrites.js';
import { sameList, unionOfStandings } from './standingByRole.js';

/**
 * #2578: the gate over a place's periods (ADR-0217 decision 3), on the
 * Cathedral of Christ the Saviour in Moscow, which stood from 1883 until
 * 5 December 1931 and stands again since 2000, on Nelson's Pillar in Dublin,
 * which stood from 1809 until 8 March 1966, and on Göbekli Tepe's use.
 */

const on = (year: number, rest: Partial<SourcedDate> = {}): SourcedDate => ({
  year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null, ...rest,
});
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const until = (from: SourcedDate | null, end: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: true, until: end, ending, what: null });
const held = (periods: SourcedPeriod[], sourceId = 5, decidedBy: number | null = null): HeldPeriods => ({ periods, sourceId, decidedBy });
const gate = (over: Partial<LifetimeGate> = {}): LifetimeGate =>
  ({ sourceId: 5, gated: true, held: true, ...over });
/** The run's view of the place's own periods, with nothing asked and no membership. */
const decide = (stored: Parameters<typeof decideLifetime>[0], place: RecordPeriods, over: LifetimeGate, today?: Parameters<typeof decideLifetime>[3]) =>
  decideLifetime(stored, { place }, over, today);
/** The lists asked, as the place's own. */
const askedList = (...says: ('stood' | 'used' | 'secular')[]) => says.map((one) => ({ says: one, ofMembership: false }));

const CURATOR = 11;
const BLOWN_UP = on(1931, { month: 12, day: 5, property: 'P576' });
const SINCE_1883 = [open(on(1883))];
const CATHEDRAL = [until(on(1883), BLOWN_UP), open(on(2000))];
const PILLAR = [until(on(1809), on(1966, { month: 3, day: 8, property: 'P576' }), 'destroyed')];
const IN_USE = [until(null, on(-7000, { span: 'millennium', property: 'P576' }))];

describe('the gate over a place\'s periods (#2578)', () => {
  it('writes periods filled where the place held none, under any source, filed as passed', () => {
    const decision = decide({}, { stood: CATHEDRAL, used: IN_USE }, gate());
    expect(decision.write).toEqual({ stood: CATHEDRAL, used: IN_USE });
    expect(decision.changes.map((c) => [c.field, c.passedTheGate, c.old])).toEqual([
      ['stood', 'first-date', null], ['used', 'first-date', null],
    ]);
    expect(decision.asked).toEqual([]);
  });

  it('passes a gap filled into a period the place holds: every date kept, and the place still standing', () => {
    const decision = decide({ stood: held(SINCE_1883) }, { stood: CATHEDRAL }, gate());
    expect(decision.write).toEqual({ stood: CATHEDRAL });
    expect(decision.changes).toMatchObject([{ field: 'stood', old: SINCE_1883, new: CATHEDRAL, passedTheGate: 'first-date' }]);
  });

  it('passes an end date filled where the place was gone with none, and how it ended where the place did not say', () => {
    const gone = [until(on(1809), null)];
    expect(decide({ stood: held(gone) }, { stood: PILLAR }, gate()).changes)
      .toMatchObject([{ field: 'stood', passedTheGate: 'first-date' }]);
    const dated = [until(on(1809), on(1966, { month: 3, day: 8 }))];
    expect(decide({ stood: held(dated) }, { stood: PILLAR }, gate()).write).toEqual({ stood: PILLAR });
  });

  it('passes every gap a run reads where the place held fewer: Ponte Santa Trinita\'s two, the Old Bridge\'s one', () => {
    const trinita = [until(on(1252), on(1557, { property: 'P576' })), until(on(1569, { property: 'P1619' }), on(1944, { property: 'P576' })), open(on(1958, { month: 3, day: 16, property: 'P1619' }))];
    // Held as it began, and held with the one gap an earlier run read.
    for (const stored of [[open(on(1252))], [until(on(1252), on(1944, { property: 'P576' })), trinita[2]]]) {
      const decision = decide({ stood: held(stored) }, { stood: trinita }, gate());
      expect(decision.write).toEqual({ stood: trinita });
      expect(decision.changes).toMatchObject([{ field: 'stood', old: stored, new: trinita, passedTheGate: 'first-date' }]);
    }
    // A gap told as a destruction fills a period that did not say how it would end.
    const mostar = [until(on(1566), on(1993, { month: 11, day: 9, property: 'P793' }), 'destroyed'), open(on(2004, { month: 7, day: 23, property: 'P793' }))];
    expect(decide({ stood: held([open(on(1566))]) }, { stood: mostar }, gate()).changes)
      .toMatchObject([{ field: 'stood', passedTheGate: 'first-date' }]);
  });

  it('asks about a list of gaps that takes one away, moves one, or leaves the place gone', () => {
    const trinita = [until(on(1252), on(1557)), until(on(1569), on(1944)), open(on(1958))];
    const stored = { stood: held(trinita) };
    // One gap fewer, though every start it keeps is one the place holds.
    expect(decide(stored, { stood: [until(on(1252), on(1944)), open(on(1958))] }, gate()).asked).toEqual(askedList('stood'));
    // As many periods, with the first gap at another year.
    expect(decide(stored, { stood: [until(on(1252), on(1333)), until(on(1345), on(1944)), open(on(1958))] }, gate()).asked).toEqual(askedList('stood'));
    // A gap more, and the last period closed: the place would leave today's lists.
    const gone = [...trinita.slice(0, 2), until(on(1958), on(2020)), until(on(2021), on(2024))];
    expect(decide(stored, { stood: gone }, gate()).asked).toEqual(askedList('stood'));
    expect(decide({ stood: held([open(on(1252))]) }, { stood: gone }, gate()).asked).toEqual(askedList('stood'));
  });

  it('asks about a gap longer than a century, which an item cannot tell a ruin from: the Odeon of Herodes Atticus', () => {
    // Destroyed in 267 and rebuilt by 1953 as its item has it; the ruin was there to visit in 1900.
    const odeon = [until(on(161), on(267, { property: 'P793' }), 'destroyed'), open(on(1953, { property: 'P793' }))];
    // Bethlehem Chapel in Prague, pulled down in 1786 and rebuilt by 1952, was truly gone: the same question, another answer.
    const chapel = [until(on(1391), on(1786, { property: 'P576' })), open(on(1952, { property: 'P793' }))];
    for (const [stored, view] of [[[open(on(161))], odeon], [[], odeon], [[open(on(1391))], chapel]] as const) {
      const decision = decide(stored.length ? { stood: held([...stored]) } : {}, { stood: [...view] }, gate());
      expect(decision).toEqual({ write: {}, asked: askedList('stood'), changes: [] });
    }
    // On a place no reader sees yet it arrives with the place, and a trusted source writes it: neither as a fill.
    for (const elsewhere of [gate({ held: false }), gate({ gated: false })]) {
      const decision = decide({}, { stood: odeon }, elsewhere);
      expect(decision.write).toEqual({ stood: odeon });
      expect(decision.changes.map((c) => [c.field, c.passedTheGate])).toEqual([['stood', undefined]]);
    }
    // A long gap the place already holds is not asked again when another is filled in beside it.
    const withEarlier = [until(on(100), on(120)), until(on(161), odeon[0].until, 'destroyed'), odeon[1]];
    expect(decide({ stood: held(odeon) }, { stood: withEarlier }, gate()).changes)
      .toMatchObject([{ field: 'stood', passedTheGate: 'first-date' }]);
  });

  it('fills a gap of a century or less, and one with an end not known, which has no length', () => {
    // Christ the Saviour's 69 years; a monument removed in 1920 and set up again in 2006; exactly a hundred years.
    for (const view of [CATHEDRAL, [until(on(1907), on(1920)), open(on(2006))], [until(on(1800), on(1850)), open(on(1950))]]) {
      expect(decide({}, { stood: view }, gate()).changes).toMatchObject([{ field: 'stood', passedTheGate: 'first-date' }]);
    }
    expect(decide({}, { stood: [until(on(161), null), open(on(1953))] }, gate()).changes).toMatchObject([{ passedTheGate: 'first-date' }]);
    // A century and a year, and a century that the dates' own width may not reach.
    expect(decide({}, { stood: [until(on(1800), on(1850)), open(on(1952))] }, gate()).asked).toEqual(askedList('stood'));
    expect(decide({}, { stood: [until(on(1700), on(1800, { span: 'century' })), open(on(1960))] }, gate()).asked).toEqual([]);
  });

  it('asks about the end of a use a run no longer reports once the item says the place was rebuilt after it', () => {
    // The Frauenkirche in Dresden: its end of 1945 was read as the end of a use, and is now the end of a standing period.
    const stored = { stood: held([open(on(1726))]), used: held([until(null, on(1945, { month: 2, day: 15, property: 'P576' }))]) };
    const view = { stood: [until(on(1726), on(1945, { month: 2, day: 15, property: 'P576' })), open(on(2005, { month: 10, day: 30, property: 'P793' }))] };
    const decision = decide(stored, view, gate());
    expect(decision.write).toEqual(view);
    expect(decision.asked).toEqual(askedList('used'));
  });

  it('holds a view that moves a date a reader sees, under a gated source, and writes it elsewhere', () => {
    const stored = { stood: held(SINCE_1883) };
    const view = { stood: [open(on(1881))] };
    expect(decide(stored, view, gate())).toEqual({ write: {}, asked: askedList('stood'), changes: [] });
    const trusted = decide(stored, view, gate({ gated: false, held: false }));
    expect(trusted.write).toEqual(view);
    expect(trusted.changes.map((c) => [c.field, c.passedTheGate])).toEqual([['stood', undefined]]);
    expect(decide(stored, view, gate({ held: false })).write).toEqual(view);
  });

  it('holds a view that drops a date the place holds, a period of it, or tells its end another way', () => {
    const stored = { stood: held(CATHEDRAL) };
    // The gap withdrawn: 1931 and 2000 are gone from the view.
    expect(decide(stored, { stood: SINCE_1883 }, gate()).asked).toEqual(askedList('stood'));
    // The start of the second period no longer stated.
    expect(decide(stored, { stood: [CATHEDRAL[0], open(null)] }, gate()).asked).toEqual(askedList('stood'));
    // An end the place holds as a destruction, reported as a removal.
    expect(decide({ stood: held(PILLAR) }, { stood: [{ ...PILLAR[0], ending: 'removed' }] }, gate()).asked).toEqual(askedList('stood'));
    // Gone with no date, and destroyed: a view that dates the end and no longer says how drops "destroyed".
    const destroyed = { stood: held([until(on(1809), null, 'destroyed')]) };
    expect(decide(destroyed, { stood: [until(on(1809), on(1966, { property: 'P576' }))] }, gate()).asked).toEqual(askedList('stood'));
    expect(decide(destroyed, { stood: PILLAR }, gate()).changes).toMatchObject([{ field: 'stood', passedTheGate: 'first-date' }]);
    // A use the place holds, with no date of its own, no longer reported.
    expect(decide({ used: held([until(null, null)]) }, {}, gate()).asked).toEqual(askedList('used'));
  });

  it('never passes the end of the last standing period as a fill: asked on a place readers see, written with an arrival', () => {
    // A reader sees the pillar: its end takes it off today's lists, whatever the place held.
    expect(decide({}, { stood: PILLAR }, gate())).toEqual({ write: {}, asked: askedList('stood'), changes: [] });
    expect(decide({ stood: held([open(on(1809))]) }, { stood: PILLAR }, gate()).asked).toEqual(askedList('stood'));
    // Nelson's Pillar arrives already gone: its end is written with it, and is no fill.
    const arrival = decide({}, { stood: PILLAR }, gate({ held: false }));
    expect(arrival.write).toEqual({ stood: PILLAR });
    expect(arrival.changes.map((c) => [c.field, c.passedTheGate])).toEqual([['stood', undefined]]);
    // Whatever the source: a trusted one asks it too on a place readers see, and writes it with an arrival.
    expect(decide({}, { stood: PILLAR }, gate({ gated: false })).asked).toEqual(askedList('stood'));
    expect(decide({}, { stood: PILLAR }, gate({ gated: false, held: false })).write).toEqual({ stood: PILLAR });
  });

  it('holds a view that says a gone place stands again', () => {
    const rebuilt = [PILLAR[0], open(on(2026))];
    expect(decide({ stood: held(PILLAR) }, { stood: rebuilt }, gate()).asked).toEqual(askedList('stood'));
  });

  it('leaves periods a curator set, and weighs another source\'s standing as its own where its kind is the place\'s only one', () => {
    const view = { stood: [open(on(1881))] };
    expect(decide({ stood: held(SINCE_1883, CURATOR, 7) }, view, gate({ gated: false })).write).toEqual({});
    // A curator's "it still stands" (the Barmaley Fountain's replica) is never taken back, nor asked.
    const barmaley = decide({ stood: held(SINCE_1883, CURATOR) }, { stood: PILLAR }, gate({ gated: false }));
    expect(barmaley).toEqual({ write: {}, asked: [], changes: [] });
    // Another source's standing, where no other kind offers the place, is weighed by the run's kind (#3093).
    expect(decide({ stood: held(SINCE_1883, 1) }, view, gate({ gated: false })).write).toEqual(view);
    expect(decide({ stood: held(SINCE_1883, 1) }, { stood: PILLAR }, gate({ gated: false })).asked).toEqual(askedList('stood'));
    expect(decide({ stood: held(SINCE_1883, 1) }, { stood: PILLAR }, gate({ gated: false, held: false })).write).toEqual({ stood: PILLAR });
  });

  it('asks another source\'s use it reads otherwise on a place readers see, and keeps it elsewhere (#3093)', () => {
    const other = [until(null, on(391, { property: 'P576' }))];
    expect(decide({ used: held(IN_USE, 1) }, { used: other }, gate()).asked).toEqual(askedList('used'));
    expect(decide({ used: held(IN_USE, 1) }, { used: other }, gate({ held: false }))).toEqual({ write: {}, asked: [], changes: [] });
  });

  it('writes what the rule settles and asks the end it cannot, on a place readers see (St. Nicholas Church, Hamburg)', () => {
    const standing = [open(on(1195))];
    const stated = [until(on(1195), on(1943, { property: 'P576' }))];
    const decision = decideLifetime({}, { place: { stood: standing }, asked: stated }, gate());
    expect(decision.write).toEqual({ stood: standing });
    expect(decision.asked).toEqual(askedList('stood'));
    // Nobody sees the place yet: nothing is asked, and the record holds the view.
    expect(decideLifetime({}, { place: { stood: standing }, asked: stated }, gate({ held: false })).asked).toEqual([]);
  });

  it('gates a membership\'s own standing as it gates the place\'s: its end is asked, never a fill (Frick Madison)', () => {
    const closed = [until(on(1966), on(2024, { month: 3, day: 3, property: 'P576' }), 'closed')];
    const seen = decideLifetime({}, { place: {}, membership: closed }, gate());
    expect(seen.asked).toEqual([{ says: 'stood', ofMembership: true }]);
    expect(seen.role).toBeUndefined();
    const arrival = decideLifetime({}, { place: {}, membership: closed }, gate({ held: false }));
    expect(arrival.role).toEqual(closed);
    expect(arrival.changes).toMatchObject([{ field: MEMBERSHIP_STOOD_FIELD, old: null, new: closed }]);
  });

  it('takes off periods the source wrote and no longer reports, through the same gate', () => {
    const stored = { used: held(IN_USE) };
    const unseen = decide(stored, {}, gate({ held: false }));
    expect(unseen).toMatchObject({ write: { used: [] }, asked: [] });
    expect(unseen.changes).toMatchObject([{ field: 'used', old: IN_USE, new: null }]);
    expect(decide(stored, {}, gate())).toEqual({ write: {}, asked: askedList('used'), changes: [] });
  });

  it('writes nothing for periods the place holds as the source reports them, wherever each was read', () => {
    const elsewhere = [until(on(1883, { property: 'P1619', statement: 'Q194474$903BF5EC-F2AC-49AD-9037-EFFF5E0E42D8' }), BLOWN_UP), open(on(2000))];
    expect(decide({ stood: held(CATHEDRAL) }, { stood: elsewhere }, gate({ gated: false }))).toEqual({
      write: {}, changes: [], asked: [],
    });
  });

  it('asks an opening on a day still ahead, which takes the place off today\'s lists until that day (#1719)', () => {
    // A catalogued museum with no standing period whose item gains P1619, official opening, 1 May 2027.
    const TODAY = { year: 2026, month: 11, day: 16 };
    const opening = [open(on(2027, { month: 5, day: 1, property: 'P1619' }))];
    expect(decide({}, { stood: opening }, gate(), TODAY)).toEqual({ write: {}, asked: askedList('stood'), changes: [] });
    // On a place no reader sees yet it is written, as a change and not as a fill.
    expect(decide({}, { stood: opening }, gate({ held: false }), TODAY).changes)
      .toMatchObject([{ field: 'stood', new: opening }]);
    expect(decide({}, { stood: opening }, gate({ held: false }), TODAY).changes[0]).not.toHaveProperty('passedTheGate');
    // From its opening day the same view is a fill.
    expect(decide({}, { stood: opening }, gate(), { year: 2027, month: 5, day: 1 }).changes)
      .toMatchObject([{ field: 'stood', passedTheGate: 'first-date' }]);
  });

  it('counts an object whose only write is a period as updated', () => {
    const unchanged = { changeType: 'unchanged' as const, changedFields: [], significance: null, curatedConflicts: [], heldFields: [] };
    const decision = decide({}, { stood: SINCE_1883 }, gate());
    expect(withLifetimeChanges(unchanged, decision)).toMatchObject({ changeType: 'updated', significance: 'minor' });
    expect(withLifetimeChanges({ ...unchanged, changeType: 'created' }, decision).changeType).toBe('created');
  });
});

describe('the dated end of a gone arrival, which enters unasked (#2682, ADR-0228)', () => {
  const BRIDGE = [until(on(1967), on(2007, { month: 8, day: 1, property: 'P576' }), 'destroyed')];

  it('reads the year and the property of the last end of a place whose every period ended', () => {
    expect(datedEndOf({ place: { stood: PILLAR } })).toEqual({ property: 'P576', year: 1966 });
    expect(datedEndOf({ place: { stood: BRIDGE } })).toEqual({ property: 'P576', year: 2007 });
    // A gap and then an end: the Stone Bridge in Tartu, blown up in 1941, by its destruction event.
    const tartu = [until(on(1784), on(1918, { property: 'P576' })), until(on(1920), on(1941, { property: 'P793' }), 'destroyed')];
    expect(datedEndOf({ place: { stood: tartu } })).toEqual({ property: 'P793', year: 1941 });
    // The end time of an item that states no end of existence: the Second Temple, 70.
    expect(datedEndOf({ place: { stood: [until(null, on(70, { property: 'P582' }), 'destroyed')] } }))
      .toEqual({ property: 'P582', year: 70 });
  });

  it('reads none where the end has no date, the place stands, or the rule could not settle the end', () => {
    // The Colossus of Rhodes: typed destroyed, with no date.
    expect(datedEndOf({ place: { stood: [until(on(-284), null, 'destroyed')] } })).toBeNull();
    expect(datedEndOf({ place: { stood: CATHEDRAL } })).toBeNull();
    expect(datedEndOf({ place: { stood: SINCE_1883 } })).toBeNull();
    expect(datedEndOf({ place: {} })).toBeNull();
    expect(datedEndOf(undefined)).toBeNull();
    // St. Nicholas Church in Hamburg: the end is asked, and the place stands meanwhile.
    expect(datedEndOf({ place: { stood: PILLAR }, asked: PILLAR })).toBeNull();
    // A date read from no property says nothing a curator could check.
    expect(datedEndOf({ place: { stood: [until(on(1809), on(1966, { property: null }))] } })).toBeNull();
  });

  it('holds the view where the run writes it with the arrival or the place holds it already', () => {
    const view = { place: { stood: PILLAR } };
    const arrival = gate({ held: false });
    expect(holdsTheView({}, view, decideLifetime({}, view, arrival))).toBe(true);
    const same = { stood: held(PILLAR) };
    expect(holdsTheView(same, view, decideLifetime(same, view, arrival))).toBe(true);
  });

  it('does not hold the view where a curator\'s list stays, or the end is asked', () => {
    const view = { place: { stood: PILLAR } };
    const curator = { stood: held(SINCE_1883, CURATOR, 7) };
    expect(holdsTheView(curator, view, decideLifetime(curator, view, gate({ held: false })))).toBe(false);
    // A reader sees the place in another kind: its end is asked there, never written.
    const seen = { stood: held(SINCE_1883) };
    expect(holdsTheView(seen, view, decideLifetime(seen, view, gate()))).toBe(false);
  });

  it('holds the view where the run\'s membership ends as it reads, though the place stands in another kind (#3093)', () => {
    const view = { place: { stood: PILLAR } };
    const since1800 = [open(on(1800))];
    const stands = { stood: held(since1800, 1) };
    const arrival = decideLifetime(stands, view, gate({ held: false }), undefined, undefined, { others: [since1800] });
    expect(arrival.write).toEqual({});
    expect(holdsTheView(stands, view, arrival)).toBe(true);
    // Seen in the other kind, the end is asked of the membership and holds nothing.
    const seen = decideLifetime(stands, view, gate(), undefined, undefined, { others: [since1800] });
    expect(seen.asked).toEqual([{ says: 'stood', ofMembership: true }]);
    expect(holdsTheView(stands, view, seen)).toBe(false);
  });

  it('follows the place where the run\'s membership reads no standing of its own: the Louvre\'s museum names no closing (#3093)', () => {
    const palace = [open(on(1546))];
    const view = { place: { stood: palace }, membership: [] };
    const seen = decideLifetime({ stood: held(palace, 1) }, view, gate(), undefined, undefined, { others: [palace] });
    expect(seen.asked).toEqual([]);
    expect(seen.role).toEqual(palace);
    expect(seen.changes).toEqual([]);
    // Where the museum's own list says it closed, an empty reading still takes it back, asked as the membership's.
    const closed = held([until(on(1793), on(2020, { property: 'P582' }), 'closed')], 1);
    const reopened = decideLifetime({ stood: held(palace, 1) }, view, gate(), undefined, closed, { others: [palace] });
    expect(reopened.asked).toEqual([{ says: 'stood', ofMembership: true }]);
  });

  it('counts that reading in the place\'s union in the same run: a new place the other kinds read from 1600 stands from 1546 (#3093)', () => {
    const palace = [open(on(1546))];
    const others = [open(on(1600))];
    const decision = decideLifetime({ stood: held(others, 1) }, { place: { stood: palace }, membership: [] }, gate({ held: false }), undefined, undefined, { others: [others] });
    expect(decision.write).toEqual({ stood: palace });
    expect(decision.role).toEqual(palace);
    expect(decision.asked).toEqual([]);
  });

  it('does not take a union the run writes for its reading: a new kind\'s end of 1850 waits while the place stands since 1900 (#3093)', () => {
    const ended = [until(on(1800), on(1850, { property: 'P576' }))];
    const view = { place: { stood: ended } };
    const since1900 = [open(on(1900))];
    const stands = { stood: held(since1900, 1) };
    const decision = decideLifetime(stands, view, gate(), undefined, undefined, { others: [since1900] });
    // The place takes the earlier years as a fill, and the membership's end is asked.
    expect(decision.write).toEqual({ stood: [...ended, ...since1900] });
    expect(decision.asked).toEqual([{ says: 'stood', ofMembership: true }]);
    expect(holdsTheView(stands, view, decision)).toBe(false);
  });
});

describe('a membership that begins later than its place (#3133)', () => {
  // The Valentin submarine pens, built from 1943, a memorial since 2015.
  const BUNKER = [open(on(1943, { month: 2 }))];
  const MEMORIAL = [open(on(2015, { property: 'P1619' }))];
  const view = { place: { stood: BUNKER }, membership: MEMORIAL };

  it('asks it on a place readers see, whatever the source, and keeps the place from its own beginning', () => {
    for (const over of [{}, { gated: false }]) {
      const seen = decideLifetime({ stood: held(BUNKER) }, view, gate(over));
      expect(seen.asked).toEqual([{ says: 'stood', ofMembership: true }]);
      expect(seen.role).toBeUndefined();
      expect(seen.write).toEqual({});
      expect(seen.changes).toEqual([]);
    }
  });

  it('asks it on a place that holds no periods yet, which a fill would otherwise write', () => {
    const seen = decideLifetime({}, view, gate());
    expect(seen.asked).toContainEqual({ says: 'stood', ofMembership: true });
    expect(seen.role).toBeUndefined();
    // The place's own beginning is a fill.
    expect(seen.write).toEqual({ stood: BUNKER });
  });

  it('writes it with the arrival, beside the place\'s own beginning', () => {
    const arrival = decideLifetime({}, view, gate({ held: false }));
    expect(arrival.write).toEqual({ stood: BUNKER });
    expect(arrival.role).toEqual(MEMORIAL);
    expect(arrival.changes).toContainEqual(expect.objectContaining({ field: MEMBERSHIP_STOOD_FIELD, new: expect.anything() }));
    expect(arrival.changes.find((change) => change.field === MEMBERSHIP_STOOD_FIELD)).not.toHaveProperty('passedTheGate');
  });

  it('asks nothing once the membership holds it', () => {
    const decision = decideLifetime({ stood: held(BUNKER) }, view, gate(), undefined, held(MEMORIAL));
    expect(decision.asked).toEqual([]);
    expect(decision.write).toEqual({});
  });

  it('takes back the start its source wrote once it reads none, and asks nothing: Mount Rushmore, built as a monument (ADR-0275)', () => {
    const rushmore = [open(on(1925, { month: 3, day: 3 }))];
    const dedicated = [open(on(1941, { month: 10, day: 31, property: 'P1619' }))];
    const none = { place: { stood: rushmore }, membership: [] };
    for (const over of [{}, { held: false }, { gated: false }]) {
      const decision = decideLifetime({ stood: held(rushmore) }, none, gate(over), undefined, held(dedicated));
      expect(decision.asked).toEqual([]);
      expect(decision.role).toEqual([]);
      expect(decision.changes).toEqual([expect.objectContaining({ field: MEMBERSHIP_STOOD_FIELD, new: null })]);
    }
    // A curator's start stays, and so does another source's; nothing held is nothing to take back.
    for (const membership of [held(dedicated, 5, CURATOR), held(dedicated, 7), undefined]) {
      const kept = decideLifetime({ stood: held(rushmore) }, none, gate(), undefined, membership);
      expect([kept.role, kept.changes, kept.asked]).toEqual([undefined, [], []]);
    }
  });

  it('never moves a shared place\'s beginning to the membership\'s, beside a kind that reads no dates or the building\'s', () => {
    // The Forbidden City: World Heritage reads the palace from 1420, Art Museums the museum from 1923.
    const palace = [open(on(1420))];
    const museum = { place: { stood: palace }, membership: [open(on(1923, { property: 'P1619' }))] };
    for (const others of [[[]], [palace]]) {
      const seen = decideLifetime({ stood: held(palace, 1) }, museum, gate(), undefined, undefined, { others });
      expect(seen.write).toEqual({});
      expect(seen.asked).toEqual([{ says: 'stood', ofMembership: true }]);
      const arrival = decideLifetime({ stood: held(palace, 1) }, museum, gate({ held: false }), undefined, undefined, { others });
      expect(arrival.write).toEqual({});
      expect(arrival.role).toEqual(museum.membership);
    }
    // Held, the membership's start still says nothing of the palace another kind's run reads.
    const other = decideLifetime({ stood: held(palace, 1) }, { place: { stood: palace } }, gate({ sourceId: 1 }), undefined, undefined, {
      others: [[open(on(1923, { property: 'P1619' }))]],
    });
    expect(other.write).toEqual({});
    expect(other.asked).toEqual([]);
  });
});

describe('a past position the run reads (#2893)', () => {
  const ASHGABAT = { lat: 37.9369, lon: 58.38 };
  const OLD_SITE: SourcedPeriod = { ...until(on(1998, { month: 12, day: 12 }), on(2010, { property: 'P582' })), at: ASHGABAT };
  const sited = (decision: ReturnType<typeof decideLifetime>) => decision.asked.filter((list) => list.says === 'sited');

  it('asks the Arch of Neutrality\'s old site on a place readers see, and writes nothing', () => {
    const decision = decideLifetime({}, { place: {}, positions: [OLD_SITE] }, gate());
    expect(sited(decision)).toEqual([{ says: 'sited', ofMembership: false }]);
    expect(decision.write).toEqual({});
    expect(decision.changes).toEqual([]);
  });

  it('asks nothing on a place readers do not see yet, nor of an item that states no old site', () => {
    expect(sited(decideLifetime({}, { place: {}, positions: [OLD_SITE] }, gate({ held: false })))).toEqual([]);
    expect(sited(decideLifetime({}, { place: {} }, gate()))).toEqual([]);
  });

  it('keeps the positions a curator wrote, and asks nothing of them again', () => {
    const decision = decideLifetime({ sited: held([OLD_SITE], CURATOR, 7) }, { place: {}, positions: [OLD_SITE] }, gate());
    expect(sited(decision)).toEqual([]);
    expect(decision.write).toEqual({});
  });
  it('holds a standing that would leave the curator\'s old site outside it, and writes one that keeps it inside', () => {
    const positions = { sited: held([OLD_SITE], CURATOR, 7) };
    // A source reading the Arch as built in 2005 would strand its central site of 1998 to 2010.
    const late = decide(positions, { stood: [open(on(2005))] }, gate());
    expect(late.write).toEqual({});
    expect(late.asked).toEqual(askedList('stood'));
    const early = decide(positions, { stood: [open(on(1998))] }, gate());
    expect(early.write).toEqual({ stood: [open(on(1998))] });
  });
});

describe('an institution\'s founding the run reads (#3105)', () => {
  const FOUNDED_1830 = [open(on(1830))];
  const founded = (decision: ReturnType<typeof decideLifetime>) => decision.write.founded;

  it('writes the Gemäldegalerie\'s first founding unasked on a place readers see, filed as passed', () => {
    const decision = decide({}, { founded: FOUNDED_1830 }, gate());
    expect(founded(decision)).toEqual(FOUNDED_1830);
    expect(decision.changes).toMatchObject([{ field: 'founded', passedTheGate: 'first-date' }]);
    expect(decision.asked).toEqual([]);
  });

  it('asks of its own source\'s new reading or a dropped one on a place readers see, and writes it on one no reader sees yet', () => {
    const changed = decide({ founded: held([open(on(1831))]) }, { founded: FOUNDED_1830 }, gate());
    expect([founded(changed), changed.asked]).toEqual([undefined, [{ says: 'founded', ofMembership: false }]]);
    const dropped = decide({ founded: held(FOUNDED_1830) }, {}, gate());
    expect([founded(dropped), dropped.asked]).toEqual([undefined, [{ says: 'founded', ofMembership: false }]]);
    const unseen = decide({ founded: held([open(on(1831))]) }, { founded: FOUNDED_1830 }, gate({ held: false }));
    expect([founded(unseen), unseen.asked]).toEqual([FOUNDED_1830, []]);
  });

  it('asks of a founding another source gave on a place readers see, and keeps a curator\'s unasked', () => {
    const other = decide({ founded: held([open(on(1831))], 2) }, { founded: FOUNDED_1830 }, gate());
    expect([founded(other), other.asked]).toEqual([undefined, [{ says: 'founded', ofMembership: false }]]);
    const curated = decide({ founded: held([open(on(1831))], CURATOR, 7) }, { founded: FOUNDED_1830 }, gate());
    expect([founded(curated), curated.asked]).toEqual([undefined, []]);
  });

  it('keeps a founding a curator took off, unasked, on a place readers see or not (#3174)', () => {
    // The curator's empty list, as the place's claim reads it (`placeStandingsOf`): the item still says 1830.
    for (const seen of [true, false]) {
      const off = decide({ founded: held([], CURATOR) }, { founded: FOUNDED_1830 }, gate({ held: seen }));
      expect([founded(off), off.asked, off.changes]).toEqual([undefined, [], []]);
    }
  });

  it('reads the standing the item starts on its founding from the curator\'s founding, and asks nothing of either (#3174)', () => {
    // The Gemäldegalerie's item says 1930 for both; the curator's 1830 moved the place's standing with it.
    const stored = { founded: held(FOUNDED_1830, CURATOR, 7), stood: held(FOUNDED_1830) };
    const again = decide(stored, { founded: [open(on(1930))], stood: [open(on(1930))] }, gate());
    expect([again.write, again.asked, again.changes]).toEqual([{}, [], []]);
    // A building's own start is the item's, whatever the founding: the Uffizi's 1560 beside a founding of 1765 read and 1581 given.
    const uffizi = decide({ founded: held([open(on(1581))], CURATOR, 7) }, { founded: [open(on(1765))], stood: [open(on(1560))] }, gate());
    expect(uffizi.write).toEqual({ stood: [open(on(1560))] });
  });
});

describe('the gate reads a place\'s standing by the role each kind offers it in (#3093)', () => {
  const TEMPLE_GONE = [until(on(142), null, 'destroyed')];
  const TEMPLE_STANDS = [open(on(142))];
  const SERAPEUM = [open(on(-287))];
  const SERAPEUM_ENDED = [until(on(-287), on(391, { property: 'P576' }), 'destroyed')];
  const roles = (...others: SourcedPeriod[][]) => ({ others });

  it('asks the Serapeum\'s end of its Places of worship membership, and leaves the place standing in Archaeology', () => {
    const stored = { stood: held(SERAPEUM, 5) };
    const decision = decideLifetime(stored, { place: { stood: SERAPEUM }, asked: SERAPEUM_ENDED }, gate({ sourceId: 4 }), undefined, undefined, roles(SERAPEUM));
    expect(decision.write).toEqual({});
    expect(decision.asked).toEqual([{ says: 'stood', ofMembership: true }]);
    // Offered in Places of worship alone, the end is the place's, as before.
    expect(decideLifetime(stored, { place: { stood: SERAPEUM }, asked: SERAPEUM_ENDED }, gate({ sourceId: 4 })).asked)
      .toEqual(askedList('stood'));
  });

  it('reopens the Temple of Antoninus and Faustina where Archaeology reads its ruin: asked once, of the place', () => {
    const stored = { stood: held(TEMPLE_GONE, 4) };
    const archaeology = gate({ sourceId: 5 });
    const seen = decideLifetime(stored, { place: { stood: TEMPLE_STANDS } }, archaeology, undefined, undefined, roles(TEMPLE_GONE));
    expect(seen.write).toEqual({});
    expect(seen.asked).toEqual(askedList('stood'));
    // On a place no reader sees, the place stands, and Places of worship keeps its end of its own (`settleMemberships`).
    const unseen = decideLifetime(stored, { place: { stood: TEMPLE_STANDS } }, gate({ sourceId: 5, held: false }), undefined, undefined, roles(TEMPLE_GONE));
    expect(unseen.write).toEqual({ stood: TEMPLE_STANDS });
    expect(unseen.role).toEqual(TEMPLE_STANDS);
  });

  it('keeps the Temple gone in Places of worship, and the place standing, when that kind reads it gone again', () => {
    const stored = { stood: held(TEMPLE_STANDS, 11, 7) };
    const decision = decideLifetime(
      stored, { place: { stood: TEMPLE_GONE } }, gate({ sourceId: 4 }), undefined, held(TEMPLE_GONE, 4), roles(TEMPLE_STANDS),
    );
    expect(decision).toMatchObject({ write: {}, asked: [], changes: [] });
    expect(decision.role).toEqual(TEMPLE_GONE);
  });

  it('leaves a place another kind reads gone gone where a run reads no dates of it: an empty view follows the others', () => {
    const stored = { stood: held(TEMPLE_GONE, 4) };
    const worldHeritage = gate({ sourceId: 1, gated: false, held: false });
    expect(decideLifetime(stored, { place: {} }, worldHeritage, undefined, undefined, roles(TEMPLE_GONE)))
      .toMatchObject({ write: {}, asked: [] });
    // A kind that reads no dates and holds a list of its own stands by it, as it does in every other kind's run.
    const ownList = decideLifetime(stored, { place: {} }, worldHeritage, undefined, held(TEMPLE_STANDS, 1), roles(TEMPLE_GONE));
    expect(ownList.write).toEqual({ stood: TEMPLE_STANDS });
  });

  it('keeps the place\'s list where the kinds\' standings make no list the rule takes, and the run\'s reading stays its kind\'s', () => {
    // One kind reads the place from a century around 1900 to 1900; another from 1850 to a century around 1850, and since 2000.
    const first = [until(on(1900, { span: 'century' }), on(1900, { property: 'P576' }), 'destroyed')];
    const second = [until(on(1850), on(1850, { span: 'century', property: 'P576' }), 'destroyed'), open(on(2000))];
    expect(unionOfStandings([first, second], { year: 2026, month: 12, day: 17 })).toBeNull();
    const decision = decideLifetime(
      { stood: held(second, 6) }, { place: { stood: first } }, gate({ sourceId: 5, gated: false, held: false }), undefined, undefined, roles(second),
    );
    // The place stands since 2000 as the other kind reads it: the run's ended list is never written over it.
    expect(decision.write.stood).toBeUndefined();
    expect(decision.role).toEqual(first);
    // On a place readers see, the run's reading is asked of its membership against the list it stands by; nothing is written.
    for (const gated of [true, false]) {
      const seen = decideLifetime(
        { stood: held(second, 6) }, { place: { stood: first } }, gate({ sourceId: 5, gated, held: true }), undefined, undefined, roles(second),
      );
      expect(seen.write).toEqual({});
      expect(seen.asked).toEqual([{ says: 'stood', ofMembership: true }]);
    }
  });

  it('asks a kind\'s own end the rule could not settle though a curator decided the place\'s list: that word is the place\'s', () => {
    const SERAPEUM_STANDS_HELD = { stood: held(SERAPEUM, CURATOR, 7) };
    const decision = decideLifetime(
      SERAPEUM_STANDS_HELD, { place: { stood: SERAPEUM }, asked: SERAPEUM_ENDED }, gate({ sourceId: 4 }), undefined, undefined, roles(SERAPEUM),
    );
    expect(decision.write).toEqual({});
    expect(decision.asked).toEqual([{ says: 'stood', ofMembership: true }]);
    // A curator's word on the kind itself is not asked again.
    const decided = decideLifetime(
      SERAPEUM_STANDS_HELD, { place: { stood: SERAPEUM }, asked: SERAPEUM_ENDED }, gate({ sourceId: 4 }), undefined, held(SERAPEUM, 4, 7), roles(SERAPEUM),
    );
    expect(decided.asked).toEqual([]);
  });

  it('leaves the Rodin Gallery\'s 1998 as it is where its World Heritage run finds no item and its museum closed', () => {
    const building = [open(on(1998))];
    // The museum's closing takes no part, and World Heritage reads no dates: no kind takes part.
    for (const over of [{ sourceId: 1, gated: false, held: false }, { sourceId: 1, gated: true, held: true }]) {
      const decision = decideLifetime({ stood: held(building, 2) }, { place: {} }, gate(over), undefined, undefined, roles([]));
      expect(decision.write).toEqual({});
      expect(decision.asked).toEqual([]);
    }
    // A view emptied of the dates its own source wrote still proposes none.
    const emptied = decideLifetime({ stood: held(building, 1) }, { place: {} }, gate({ sourceId: 1, gated: false, held: false }), undefined, undefined, roles([]));
    expect(emptied.write.stood).toEqual([]);
  });

  it('leaves a museum\'s closing out of the place\'s union, its closing its own, and reopens nothing by its reading of the building', () => {
    const building = [open(on(1966))];
    const closing = [until(on(1966), on(2024, { property: 'P576' }), 'closed')];
    const otherKind = [until(on(1966), on(2020, { property: 'P576' }), 'destroyed')];
    const decision = decideLifetime(
      { stood: held(otherKind, 6) }, { place: { stood: building }, membership: closing }, gate({ sourceId: 2, held: false }),
      undefined, undefined, roles(otherKind),
    );
    // A closing ends the museum, never the place, and the museum's reading of the building reopens no building another kind reads destroyed.
    expect(decision.write.stood).toBeUndefined();
    expect(decision.asked).toEqual([]);
    expect(decision.role).toEqual(closing);
    // A curator's word that the museum closed takes no part either.
    const decided = decideLifetime(
      { stood: held(otherKind, 6) }, { place: { stood: building } }, gate({ sourceId: 2, held: false }),
      undefined, held(closing, 11), roles(otherKind),
    );
    expect(decided.write.stood).toBeUndefined();
    expect(decided.asked).toEqual([]);
    // Where the other kind reads the building standing, the union is its standing, and no place's list ends closed.
    const standingElse = decideLifetime(
      {}, { place: { stood: building }, membership: closing }, gate({ sourceId: 2, held: false }), undefined, undefined, roles(building),
    );
    expect(standingElse.write.stood).toEqual(building);
  });

  it('counts a curator\'s end of the run\'s membership in the union, not the run\'s reading over it', () => {
    // Both kinds' ends of the Serapeum decided by a curator; Places of worship's run reads it standing again.
    const stored = { stood: held(SERAPEUM_ENDED, 5) };
    const decision = decideLifetime(
      stored, { place: { stood: SERAPEUM } }, gate({ sourceId: 4, held: false }), undefined, held(SERAPEUM_ENDED, 4, 7), roles(SERAPEUM_ENDED),
    );
    expect(decision.write.stood).toBeUndefined();
    // Under the curator source, the account that decided it deleted, it is the curator's still.
    const orphaned = decideLifetime(
      stored, { place: { stood: SERAPEUM } }, gate({ sourceId: 4, held: false }), undefined, held(SERAPEUM_ENDED, CURATOR), roles(SERAPEUM_ENDED),
    );
    expect(orphaned.write.stood).toBeUndefined();
  });

  it('leaves what the place was used for to the kinds that read it standing', () => {
    const stored = { stood: held(SERAPEUM, 5), used: held([until(null, on(391))], 4) };
    const decision = decideLifetime(
      stored, { place: { stood: SERAPEUM_ENDED } }, gate({ sourceId: 4, held: false }), undefined, undefined, roles(SERAPEUM),
    );
    expect(decision.write.used).toBeUndefined();
    expect(decision.asked).toEqual([]);
  });

  it('asks once a gap of over a century the place holds unasked: the Odeon of Herodes Atticus', () => {
    const odeon = [until(on(161), on(267, { property: 'P793' }), 'destroyed'), open(on(1953, { property: 'P793' }))];
    expect(decide({ stood: held(odeon) }, { stood: odeon }, gate())).toEqual({ write: {}, asked: askedList('stood'), changes: [] });
    // Answered by a curator, unseen, or under a source that holds nothing for a curator, it is not asked.
    expect(decide({ stood: held(odeon, CURATOR, 7) }, { stood: odeon }, gate()).asked).toEqual([]);
    expect(decide({ stood: held(odeon) }, { stood: odeon }, gate({ held: false })).asked).toEqual([]);
    expect(decide({ stood: held(odeon) }, { stood: odeon }, gate({ gated: false })).asked).toEqual([]);
    // A gap of a century or less is never asked again.
    expect(decide({ stood: held(CATHEDRAL) }, { stood: CATHEDRAL }, gate()).asked).toEqual([]);
  });
});

describe('a named use the run reads (#3133, ADR-0217 decisions 2 and 3)', () => {
  // Hagia Sophia, begun in 537: a mosque from 1453 until 1931 and since 10 July 2020, read from its classes.
  const BEGUN = [open(on(537))];
  const OTTOMAN: SourcedPeriod = { ...until(on(1453, { property: 'P31' }), on(1931, { property: 'P31' })), what: 'mosque', useClass: 'Q32815' };
  const MOSQUE: SourcedPeriod = { ...open(on(2020, { month: 7, day: 10, property: 'P31' })), what: 'mosque', useClass: 'Q32815' };
  const NAMED = [OTTOMAN, MOSQUE];

  it('never writes Hagia Sophia\'s mosques, and asks them on a place readers see', () => {
    const decision = decide({}, { stood: BEGUN, used: NAMED }, gate());
    expect(decision.write).toEqual({ stood: BEGUN });
    expect(decision.asked).toEqual(askedList('used'));
    expect(decision.changes.map((change) => change.field)).toEqual(['stood']);
  });

  it('asks them whatever the source, a trusted one too', () => {
    const decision = decide({}, { stood: BEGUN, used: NAMED }, gate({ gated: false }));
    expect(decision.write).toEqual({ stood: BEGUN });
    expect(decision.asked).toEqual(askedList('used'));
  });

  it('lets them wait on the record of a place no reader sees yet, and writes none with the arrival', () => {
    const decision = decide({}, { stood: BEGUN, used: NAMED }, gate({ held: false }));
    expect(decision.write).toEqual({ stood: BEGUN });
    expect(decision.asked).toEqual([]);
  });

  it('writes the end of a use no source names through the gate as before, and asks the named ones beside it', () => {
    const view = { used: [...IN_USE, OTTOMAN] };
    const seen = decide({}, view, gate());
    expect(seen.write).toEqual({ used: IN_USE });
    expect(seen.changes).toMatchObject([{ field: 'used', old: null, new: IN_USE, passedTheGate: 'first-date' }]);
    expect(seen.asked).toEqual(askedList('used'));
    expect(decide({}, view, gate({ held: false })).write).toEqual({ used: IN_USE });
    // The source's own list as it holds it is written again by nobody, and the named ones are still asked.
    const held5 = decide({ used: held(IN_USE) }, view, gate());
    expect(held5.write).toEqual({});
    expect(held5.asked).toEqual(askedList('used'));
  });

  it('asks nothing once the place\'s uses are a curator\'s, and writes over none of them', () => {
    for (const curators of [held([OTTOMAN], CURATOR, 7), held([OTTOMAN, MOSQUE], 5, 7)]) {
      expect(decide({ used: curators }, { used: NAMED }, gate())).toEqual({ write: {}, asked: [], changes: [] });
      expect(decide({ used: curators }, { used: NAMED }, gate({ gated: false }))).toEqual({ write: {}, asked: [], changes: [] });
    }
  });

  it('reads two uses of other classes as two lists, whatever their years', () => {
    expect(sameList([OTTOMAN], [{ ...OTTOMAN, useClass: 'Q33506' }])).toBe(false);
    expect(sameList([OTTOMAN], [{ ...OTTOMAN }])).toBe(true);
  });
});

describe('the spans not in worship a run reads (#3254, ADR-0274 decision 3)', () => {
  // The Old Synagogue in Kraków, a museum since 1958 by its class; I Gesuiti in Venice, a hospital since 1154 by a use statement.
  const BUILT = [open(on(1407))];
  const MUSEUM = [open(on(1958, { property: 'P31' }))];
  const HOSPITAL = [open(on(1154, { property: 'P366' }))];
  const view = (secular: SourcedPeriod[], asked?: SourcedPeriod[]) => ({ place: { stood: BUILT, secular }, ...(asked ? { secularAsked: asked } : {}) });

  it('sets a span a dated class states as a fill, under any source, and asks nothing', () => {
    const decision = decideLifetime({ stood: held(BUILT) }, view(MUSEUM), gate());
    expect(decision.write).toEqual({ secular: MUSEUM });
    expect(decision.changes).toMatchObject([{ field: 'secular', old: null, new: MUSEUM, passedTheGate: 'first-date' }]);
    expect(decision.asked).toEqual([]);
  });

  it('asks a span a use statement alone states on a place readers see, whatever the source, and sets none', () => {
    for (const over of [{}, { gated: false }]) {
      const decision = decideLifetime({ stood: held(BUILT) }, view([], HOSPITAL), gate(over));
      expect(decision.write).toEqual({});
      expect(decision.asked).toEqual(askedList('secular'));
    }
    // On a place no reader sees, it waits on the record.
    expect(decideLifetime({ stood: held(BUILT) }, view([], HOSPITAL), gate({ held: false })).asked).toEqual([]);
  });

  it('sets what a class states and asks the rest, and asks nothing the place holds already', () => {
    const both = [...MUSEUM.map((span) => ({ ...span, ended: true, until: on(1970, { property: 'P31' }) })), ...HOSPITAL.map((span) => ({ ...span, from: on(1990, { property: 'P366' }) }))];
    const decision = decideLifetime({ stood: held(BUILT) }, view([both[0]], both), gate());
    expect(decision.write).toEqual({ secular: [both[0]] });
    expect(decision.asked).toEqual(askedList('secular'));
    expect(decideLifetime({ stood: held(BUILT), secular: held(both, 5, 7) }, view([both[0]], both), gate()).asked).toEqual([]);
  });

  it('keeps a curator\'s empty list against a run that reads a span again, asking once, as for a ruin', () => {
    const curators = { stood: held(BUILT), secular: held([], CURATOR, 7) };
    const decision = decideLifetime(curators, view(MUSEUM), gate());
    expect(decision.write).toEqual({});
    expect(decision.asked).toEqual(askedList('secular'));
    // A span the curator ended stays theirs, and a run that reads it open asks no more than a curator's list in force.
    expect(decideLifetime({ ...curators, secular: held(MUSEUM, CURATOR, 7) }, view(MUSEUM), gate())).toEqual({ write: {}, asked: [], changes: [] });
  });
});
