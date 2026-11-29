import { describe, expect, it } from 'vitest';
import { criteriaOfText, criteriaSet } from './heritage.js';

describe('the criteria a World Heritage Site is inscribed under (#2648)', () => {
  it('reads them as UNESCO\'s dataset writes them: Cologne Cathedral (i)(ii)(iv)', () => {
    expect(criteriaOfText('(i)(ii)(iv)')).toEqual(['(i)', '(ii)', '(iv)']);
  });

  it('holds a set: criterion (ii) said twice is one (statements-082)', () => {
    expect(criteriaSet(['(ii)', '(ii)', '(iii)'])).toEqual(['(ii)', '(iii)']);
  });

  it('keeps the List\'s order, whatever order a source names them in: the M\'Zab Valley (ii)(iii)(v) (settle-195)', () => {
    expect(criteriaSet(['(v)', '(ii)', '(iii)'])).toEqual(['(ii)', '(iii)', '(v)']);
    expect(criteriaOfText('(V)(II)(iii)')).toEqual(['(ii)', '(iii)', '(v)']);
  });

  it('reads no criteria as none, never as an empty set: Auschwitz Birkenau, inscribed under (vi) alone, which the dataset leaves out', () => {
    expect(criteriaOfText(null)).toBeNull();
    expect(criteriaOfText('')).toBeNull();
    expect(criteriaSet(['(xi)'])).toBeNull();
  });
});
