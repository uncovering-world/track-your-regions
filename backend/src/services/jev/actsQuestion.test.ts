import { describe, expect, it } from 'vitest';
import type { JevChoiceOutcome } from './jevClient.js';
import { actsOf, actsQuestion, yearsWritten } from './actsQuestion.js';

const no: JevChoiceOutcome = { choice: 'no', confidence: 1, probabilities: { yes: 0, no: 1 } };
const yes = (confidence = 1): JevChoiceOutcome => ({ choice: 'yes', confidence, probabilities: { yes: confidence } });
const year = (choice: string, confidence = 1): JevChoiceOutcome => ({ choice, confidence, probabilities: { [choice]: confidence } });
const NO_YEARS = { fromYear: null, untilYear: null };
const answers = (over: Record<string, JevChoiceOutcome> = {}) =>
  ({ near: no, died: no, worked: no, studied: no, lived: no, born: no, ...over });

describe('what a famous person did at their marker, as Jev is asked it (ADR-0279)', () => {
  it('asks the five acts and near together, the inscription as data on one line', () => {
    const { state, questions } = actsQuestion('Ada Lovelace', ' Lived \n near this site ');
    expect(state).toEqual({ person: 'Ada Lovelace', inscription: 'Lived near this site' });
    expect(Object.keys(questions)).toEqual(['born', 'lived', 'studied', 'worked', 'died', 'near']);
    for (const { instructions, criteria } of Object.values(questions)) {
      expect(instructions).not.toContain('Ada');
      expect(Object.keys(criteria)).toEqual(['yes', 'no']);
    }
  });

  it('offers the years the inscription writes, and asks of none where it writes none', () => {
    const { questions } = actsQuestion('Carl Friedrich Gauss', 'Carl Friedrich Gauss 1808-1816');
    expect(Object.keys(questions).slice(-2)).toEqual(['from', 'until']);
    expect(Object.keys(questions.from.criteria)).toEqual(['1808', '1816', 'none']);
    expect(questions.until.criteria).toEqual(questions.from.criteria);
    expect(actsQuestion('Franz Kafka', 'Franz Kafka lived here').questions).not.toHaveProperty('from');
  });

  it.each([
    ['Ez iskola helyén állt 1838-40 telén', ['1838', '1840']],
    ['Dietrich Bonhoeffer 1906 - 1945, pastor 1933–5', ['1906', '1933', '1935', '1945']],
    ['Winter 1835/36', ['1835', '1836']],
    ['geb. 23.3.1882 / gest. 14.4.1935', ['1882', '1935']],
    // A day after a year, a house number and a phone are no years.
    ['1864 - 20 XI 1925, Nr. 1998/2, 12345678', ['1864', '1925', '1998']],
    ['MDCCCXII', []],
  ])('reads the years of "%s"', (inscription, years) => {
    expect(yearsWritten(inscription)).toEqual(years);
  });

  const asked = (over: Record<string, JevChoiceOutcome> = {}, years = false) => {
    const { questions } = actsQuestion('A person', years ? 'In 1840, 1893' : 'Lived here');
    return actsOf(questions, { ...answers(), ...(years ? { from: year('none'), until: year('none') } : {}), ...over });
  };

  it('counts a yes at 0.6 or more, in the order of a life', () => {
    expect(asked({ died: yes(0.6), born: yes(0.599), lived: yes(), near: yes(0.98) })).toEqual({ ...NO_YEARS, acts: ['lived', 'died'], near: true });
    // Sure of the no is not a yes.
    expect(asked()).toEqual({ ...NO_YEARS, acts: [], near: false });
  });

  it('counts each year at 0.6 or more, on its own', () => {
    expect(asked({ lived: yes(), from: year('1840', 0.59), until: year('1893', 0.6) }, true)).toMatchObject({ fromYear: null, untilYear: 1893 });
    expect(asked({ lived: yes(), from: year('1840'), until: year('1893') }, true)).toMatchObject({ fromYear: 1840, untilYear: 1893 });
    expect(asked({ lived: yes(), from: year('1893'), until: year('1840') }, true)).toMatchObject(NO_YEARS);
  });

  it('gives a birth no later year and a death no earlier one', () => {
    const both = { from: year('1840'), until: year('1893') };
    expect(asked({ ...both, died: yes() }, true)).toMatchObject({ acts: ['died'], fromYear: null, untilYear: 1893 });
    expect(asked({ ...both, born: yes() }, true)).toMatchObject({ acts: ['born'], fromYear: 1840, untilYear: null });
    expect(asked({ ...both, lived: yes(), died: yes() }, true)).toMatchObject({ fromYear: 1840, untilYear: 1893 });
  });

  it('reads nothing where an answer was refused or did not come: an act not answered is not a no', () => {
    expect(asked({ worked: { refused: true } })).toBeNull();
    expect(asked({ until: { refused: true } }, true)).toBeNull();
    const { questions } = actsQuestion('A person', 'Lived here');
    expect(actsOf(questions, { born: yes(), lived: yes(), studied: no, worked: no, died: no })).toBeNull();
  });
});
