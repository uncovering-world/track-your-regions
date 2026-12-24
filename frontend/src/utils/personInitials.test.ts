import { describe, expect, it } from 'vitest';
import { personInitials } from './personInitials';

describe('personInitials', () => {
  it.each([
    ['Franz Schubert', 'FS'],
    ['J. R. R. Tolkien', 'JT'],
    ['Ludwig van Beethoven', 'LB'],
    ['Voltaire', 'V'],
    ['Émile Zola', 'ÉZ'],
    ['Лев Толстой', 'ЛТ'],
    ['Joseph Freiherr von Eichendorff', 'JE'],
    ['Malcolm X', 'M'],
    ['Catherine of Aragon', 'C'],
    ['Charles IV', 'C'],
    ['William Thomson, 1st Baron Kelvin', 'WT'],
    ['Ernest Rutherford 1st Baron Rutherford', 'ER'],
    ['bell hooks', 'BH'],
    ['夏目漱石', '夏'],
    ['1920', ''],
    ['', ''],
  ])('%s is %s', (name, initials) => {
    expect(personInitials(name)).toBe(initials);
  });
});
