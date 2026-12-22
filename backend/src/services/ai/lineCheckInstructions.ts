/**
 * What the two models are told when they check a monument's *Commemorates*
 * line against its article (#3365, ADR-0295). `services/sync/places/lineCheck.ts`
 * asks the question and reads the answer. A change of these words raises its
 * `LINE_QUESTION_VERSION`, since the kept answers are answers to them, and
 * wants the lines measured again.
 */

import { UNTRUSTED_DATA_RULE } from './openaiShared.js';

/** The question as #3365 measured it, word for word. */
const MEASURED_INSTRUCTIONS = `You check one line on a traveller's card about a monument, a memorial or a work of public art. The line
says what the place commemorates, and names one or more subjects, numbered. You are given the place's name and the
beginning of its Wikipedia article. Judge every subject by the text, as a part of the whole line: a visitor reads all of
them together.

verdict:
- "fits": the text or the place's own name says the place commemorates, honours, marks or is dedicated to the subject,
  alone or together with the line's other subjects. That holds as well where it says so of the subject's people, dead,
  followers, culture or work, or gives the same event in other words. A statue, a bust or a tomb of the subject fits, and
  so does a monument, a memorial, a square or a park that carries the subject's name in the subject's honour. People who
  fought in a war, lived through it or died in it stand for that war, of whatever nation, town or unit.
- "narrower": the subject is true and too wide. The text says the place is for one battle, massacre, day or episode
  inside it. Name that one in "subject".
- "says_nothing": the subject names nobody and nothing that happened, while the text is about particular people, deeds or
  events: a topic, a field or a place's whole history, an industry, an armed force, or a class of people such as a trade,
  a status or a nationality. A people fits only where the text says the place is for that people. Name in "subject" what
  the text says it is for.
- "not_this": the text says the place is for something else; or the subject is only the maker, the owner, the builder, the
  restorer or the one who paid; or a building, a bridge, a road, a fountain or a gate only bears the subject's name; or the
  place honours several alike and the line leaves the others out. Name in "subject" what the text says it is for, or leave
  it empty where the place commemorates nothing.
- "silent": neither the text nor the name says what the place is for.

evidence: the words of the text that decide it, at most 25 words, or empty.
Answer once for every numbered subject, in order.`;

/** The question with the repository's rule that quoted text is data rather than instructions. */
export function lineInstructions(): string {
  return `${MEASURED_INSTRUCTIONS}\n${UNTRUSTED_DATA_RULE}`;
}
