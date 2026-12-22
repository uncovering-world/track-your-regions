import { describe, expect, it } from 'vitest';
import type { JevChoiceOutcome } from './jevClient.js';
import { actsOf, actsQuestion } from './actsQuestion.js';

const no: JevChoiceOutcome = { choice: 'no', confidence: 1, probabilities: { yes: 0, no: 1 } };
const yes = (confidence = 1): JevChoiceOutcome => ({ choice: 'yes', confidence, probabilities: { yes: confidence } });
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

  it('counts a yes at 0.6 or more, in the order of a life', () => {
    expect(actsOf(answers({ died: yes(0.6), born: yes(0.599), lived: yes(), near: yes(0.98) }))).toEqual({ acts: ['lived', 'died'], near: true });
    // Sure of the no is not a yes.
    expect(actsOf(answers())).toEqual({ acts: [], near: false });
  });

  it('reads nothing where an answer was refused or did not come: an act not answered is not a no', () => {
    expect(actsOf(answers({ worked: { refused: true } }))).toBeNull();
    expect(actsOf({ born: yes(), lived: yes(), studied: no, worked: no, died: no })).toBeNull();
  });
});
