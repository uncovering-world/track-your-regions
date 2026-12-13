import { describe, expect, it } from 'vitest';
import type { HeldPeriods, RecordPeriods, SourcedDate, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import {
  datedEndOf, decideLifetime, holdsTheView, MEMBERSHIP_STOOD_FIELD, withLifetimeChanges, type LifetimeGate,
} from './lifetimeWrites.js';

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
const askedList = (...says: ('stood' | 'used')[]) => says.map((one) => ({ says: one, ofMembership: false }));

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

  it('leaves periods a curator set, or another source wrote, and asks only an end of the place\'s standing', () => {
    const view = { stood: [open(on(1881))] };
    expect(decide({ stood: held(SINCE_1883, CURATOR, 7) }, view, gate({ gated: false })).write).toEqual({});
    expect(decide({ stood: held(SINCE_1883, 1) }, view, gate({ gated: false })).write).toEqual({});
    expect(decide({ stood: held(SINCE_1883, 1) }, view, gate({ gated: false })).asked).toEqual([]);
    // A curator's "it still stands" (the Barmaley Fountain's replica) is never taken back, nor asked.
    const barmaley = decide({ stood: held(SINCE_1883, CURATOR) }, { stood: PILLAR }, gate({ gated: false }));
    expect(barmaley).toEqual({ write: {}, asked: [], changes: [] });
    // Another source's list the run's view would end is asked on a place readers see, and only there.
    expect(decide({ stood: held(SINCE_1883, 1) }, { stood: PILLAR }, gate({ gated: false })).asked).toEqual(askedList('stood'));
    expect(decide({ stood: held(SINCE_1883, 1) }, { stood: PILLAR }, gate({ gated: false, held: false })).asked).toEqual([]);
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
    expect(seen.writeMembership).toBeUndefined();
    const arrival = decideLifetime({}, { place: {}, membership: closed }, gate({ held: false }));
    expect(arrival.writeMembership).toEqual(closed);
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

  it('does not hold the view where another source\'s or a curator\'s list stays, or the end is asked', () => {
    const view = { place: { stood: PILLAR } };
    const another = { stood: held(SINCE_1883, 1) };
    expect(holdsTheView(another, view, decideLifetime(another, view, gate({ held: false })))).toBe(false);
    const curator = { stood: held(SINCE_1883, CURATOR, 7) };
    expect(holdsTheView(curator, view, decideLifetime(curator, view, gate({ held: false })))).toBe(false);
    // A reader sees the place in another kind: its end is asked there, never written.
    const seen = { stood: held(SINCE_1883) };
    expect(holdsTheView(seen, view, decideLifetime(seen, view, gate()))).toBe(false);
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
