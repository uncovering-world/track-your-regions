import { describe, expect, it } from 'vitest';
import { offeredArticleName } from './articleName';

describe('offeredArticleName', () => {
  it('offers a title that is another name', () => {
    expect(offeredArticleName('Sannenzaka', ['Three-year Slope', 'Three-year Hill'])).toBe('Sannenzaka');
  });

  it('offers nothing where the title is a name already there, however it is written', () => {
    expect(offeredArticleName('Poznań Cathedral', ['Archcathedral Basilica', 'Poznan cathedral'])).toBeNull();
    expect(offeredArticleName("St Peter's Basilica", ['St Peters Basilica'])).toBeNull();
    expect(offeredArticleName('Notre-Dame de Paris', ['Notre Dame de Paris'])).toBeNull();
    expect(offeredArticleName(null, ['Three-year Slope'])).toBeNull();
  });
});
