import { describe, expect, it } from 'vitest';
import type { Period, PeriodDate } from '../shared/periodWords';
import { heldShape } from './heldPeriodShape';

const on = (year: number, month: number | null = null, day: number | null = null): PeriodDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });
const open = (from: PeriodDate | null): Period => ({ from, ended: false, until: null, ending: null });
const ended = (from: PeriodDate | null, until: PeriodDate | null, ending: Period['ending'] = null): Period =>
  ({ from, ended: true, until, ending });

describe('heldShape', () => {
  it('asks whether a place readers see standing is gone: the Kakhovka Dam, 6 June 2023', () => {
    const until = on(2023, 6, 6);
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'stood', current: [open(on(1956))], proposed: [ended(on(1956), until, 'destroyed')] }))
      .toEqual({ shape: 'gone', until, ending: 'destroyed' });
    // Gone with no date given: the Colossus of Rhodes as a source might read it.
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'stood', current: [], proposed: [ended(null, null)] }))
      .toEqual({ shape: 'gone', until: null, ending: null });
  });

  it('asks whether a kind\'s own standing closed: Frick Madison, 3 March 2024', () => {
    const until = on(2024, 3, 3);
    expect(heldShape({ placeStood: [], ofMembership: true, says: 'stood', current: [open(on(2021, 3, 18))], proposed: [ended(on(2021, 3, 18), until, 'closed')] }))
      .toEqual({ shape: 'closed', until });
  });

  it('asks what was left between an end and a start more than a century apart: the Odeon of Herodes Atticus, 267 to 1953', () => {
    expect(heldShape({
      placeStood: [], ofMembership: false, says: 'stood', current: [open(on(161))], proposed: [ended(on(161), on(267)), open(on(1953))],
    })).toEqual({ shape: 'gap', from: on(267), to: on(1953), since: on(161) });
  });

  it('asks no gap where the years between may be less than a century: the century of 1800 to 1960', () => {
    // The century of 1800 may end on 31 December 1899, some 60 years before 1960.
    const century = { ...on(1800), span: 'century' as const };
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'stood', current: [open(on(1700))], proposed: [ended(on(1700), century), open(on(1960))] }))
      .toEqual({ shape: 'dates' });
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'stood', current: [open(on(1700))], proposed: [ended(on(1700), on(1800)), open(on(1960))] }))
      .toEqual({ shape: 'gap', from: on(1800), to: on(1960), since: on(1700) });
  });

  it('asks whether a place is open where its opening is still ahead', () => {
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'stood', current: [], proposed: [open(on(2999))] })).toEqual({ shape: 'opening' });
  });

  it('asks when a kind\'s standing began where it begins later than the place: the Valentin submarine pens, 1943 and 2015 (#3133)', () => {
    const built = [open(on(1943, 2))];
    expect(heldShape({ placeStood: built, ofMembership: true, says: 'stood', current: [], proposed: [open(on(2015))] }))
      .toEqual({ shape: 'begins', from: on(2015), built: on(1943, 2), since: on(1943, 2) });
    // Against the kind's own list where it holds one.
    expect(heldShape({ placeStood: built, ofMembership: true, says: 'stood', current: [open(on(2000))], proposed: [open(on(2015))] }))
      .toEqual({ shape: 'begins', from: on(2015), built: on(1943, 2), since: on(2000) });
  });

  it('asks no start of the place\'s own list, nor one no later than what the membership stands as', () => {
    const built = [open(on(1943))];
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'stood', current: built, proposed: [open(on(2015))] })).toEqual({ shape: 'dates' });
    expect(heldShape({ placeStood: built, ofMembership: true, says: 'stood', current: [], proposed: [open(on(1943))] })).toEqual({ shape: 'dates' });
    expect(heldShape({ placeStood: built, ofMembership: true, says: 'stood', current: [open(on(2015))], proposed: [open(on(2015))] }))
      .toEqual({ shape: 'dates' });
    expect(heldShape({ placeStood: [], ofMembership: true, says: 'stood', current: [], proposed: [open(on(2015))] })).toEqual({ shape: 'dates' });
  });

  it('asks a plain change of dates otherwise', () => {
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'stood', current: [open(on(1883))], proposed: [ended(on(1883), on(1931)), open(on(2000))] }))
      .toEqual({ shape: 'dates' });
  });

  it("asks a place's uses one by one where the source or the place names one, and as dates where neither does (#3133)", () => {
    const mosque = { ...ended(on(1453), on(1931)), what: 'mosque', useClass: 'Q32815' };
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'used', current: [], proposed: [ended(null, on(1900)), mosque] }))
      .toEqual({ shape: 'uses' });
    // Göbekli Tepe's unnamed end of use, and a source that no longer reports any: a yes still takes the list.
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'used', current: [], proposed: [ended(null, on(1900))] })).toEqual({ shape: 'dates' });
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'used', current: [ended(null, on(1900))], proposed: [] })).toEqual({ shape: 'dates' });
    // Another source's unnamed end of 1420 beside the mosque a curator confirmed: a dates yes would replace it unseen.
    expect(heldShape({ placeStood: [], ofMembership: false, says: 'used', current: [mosque], proposed: [ended(null, on(1420))] }))
      .toEqual({ shape: 'uses' });
  });

  it('asks whether a place of worship a source reads out of worship today is in worship, and any other such list as dates (#3254)', () => {
    const since = on(1154);
    expect(heldShape({ ofMembership: false, says: 'secular', current: [], proposed: [open(since)], placeStood: [] }))
      .toEqual({ shape: 'worship', since });
    expect(heldShape({ ofMembership: false, says: 'secular', current: [], proposed: [open(null)], placeStood: [] }))
      .toEqual({ shape: 'worship', since: null });
    // Hagia Sophia's 1935–2020: a no to "in worship?" would write a span that says it is in worship today.
    expect(heldShape({ ofMembership: false, says: 'secular', current: [], proposed: [ended(on(1935), on(2020))], placeStood: [] }))
      .toEqual({ shape: 'dates' });
    // Readers see one open already: "Yes, services are held" would keep it.
    expect(heldShape({ ofMembership: false, says: 'secular', current: [open(on(1958))], proposed: [open(on(1947))], placeStood: [] }))
      .toEqual({ shape: 'dates' });
    // Readers see an ended one: the worship card shows none, and its no would drop it unseen.
    expect(heldShape({ ofMembership: false, says: 'secular', current: [ended(on(1790), on(1803))], proposed: [open(on(1905))], placeStood: [] }))
      .toEqual({ shape: 'dates' });
  });
});
