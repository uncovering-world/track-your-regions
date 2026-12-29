/**
 * What stands where a place stood, on both cards (#3022): Nelson's Pillar and
 * the Spire of Dublin, Old St. Peter's, whose start is known to its century,
 * and a place that nothing replaced.
 */

import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('./PlaceLink', () => ({ PlaceLink: ({ place }: { place: { name: string } }) => <a href="#place">{place.name}</a> }));

import { ReplacementLines } from './ReplacementLines';

const day = (year: number, more: Partial<{ month: number; day: number; span: 'century'; circa: boolean }> = {}) =>
  ({ year, month: null, day: null, span: null, circa: false, ...more });
const place = (name: string, from: ReturnType<typeof day> | null, until: ReturnType<typeof day> | null) =>
  ({ id: 1, name, from, until, kind_id: 6, regions: [], may_remove: false });
const PILLAR = place('Nelson’s Pillar', day(1809, { month: 10, day: 21 }), day(1966, { month: 3, day: 8 }));
const said = (details: Parameters<typeof ReplacementLines>[0]['details']) => render(<ReplacementLines details={details} />).container;

describe('the lines about what stands where a place stood', () => {
  it('names what came after with the year it first stood', () => {
    expect(said({ gone: true, replaces: [], replaced_by: [place('Spire of Dublin', day(2003), null)] }))
      .toHaveTextContent(/^Replaced by Spire of Dublin \(2003\)$/);
  });

  it('names what came before with its years alone', () => {
    expect(said({ gone: false, replaces: [PILLAR], replaced_by: [] })).toHaveTextContent(/^Stands where Nelson’s Pillar stood \(1809–1966\)$/);
    expect(said({ gone: true, replaces: [PILLAR], replaced_by: [] })).toHaveTextContent(/^Stood where Nelson’s Pillar stood/);
  });

  it('says a coarse or a missing date as it is known', () => {
    const old = (from: ReturnType<typeof day> | null, until: ReturnType<typeof day> | null) =>
      said({ gone: false, replaces: [place('Old St. Peter’s Basilica', from, until)], replaced_by: [] });
    expect(old(null, day(1505, { circa: true }))).toHaveTextContent(/stood \(until around 1505\)$/);
    expect(old(day(301, { span: 'century' }), day(1505))).toHaveTextContent(/stood \(the 4th century–1505\)$/);
    expect(old(null, null)).toHaveTextContent(/stood$/);
  });

  it('draws nothing where nothing was replaced', () => {
    expect(said({ gone: false, replaces: [], replaced_by: [] })).toBeEmptyDOMElement();
  });
});
