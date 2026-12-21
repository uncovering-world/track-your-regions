/**
 * The rows the worship question reads a source's spans by (#3254): a class or
 * a use, named by the statement a start or, where none is stated, an end was
 * read from.
 */

import { describe, expect, it } from 'vitest';
import { worshipRows } from './WorshipReadTable';

const day = (year: number, property: string) => ({ year, month: null, day: null, span: null, circa: false, property, statement: null });

describe('worshipRows', () => {
  it('names a use by its end where its start is not stated, and a class with no date by its start alone', () => {
    expect(worshipRows([{ from: null, ended: true, until: day(1987, 'P366'), ending: null, classLabel: 'warehouse' }])[0].read).toBe('Used as');
    expect(worshipRows([{ from: null, ended: false, until: null, ending: null, classLabel: 'secularized church' }]))
      .toEqual([{ read: 'Class', value: 'secularized church', marked: true }, { read: 'Since', value: 'not stated', marked: false }]);
  });
});
