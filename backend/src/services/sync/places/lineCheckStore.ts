/**
 * The two models' answers about a monument's Commemorates line, kept
 * (`workbench.subject_line_checks`, `db/init/04-subjects.sql`, #3365): one row
 * per article, set of subjects, model and version of the question, holding the
 * revision the article stood at. `lineCheck.ts` decides what an answer means.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { SubjectLineChecksRow } from '../../../db/schema.generated.js';
import { keptItems, LINE_QUESTION_VERSION, lineKey, type LineAnswerStore, type SubjectAnswer } from './lineCheck.js';

type KeptRow = Pick<SubjectLineChecksRow, 'title' | 'subjects' | 'model' | 'revid'> & { answers: SubjectAnswer[] };

export const lineAnswerStore: LineAnswerStore = {
  async kept(wiki, titles) {
    const { rows } = await pool.query<KeptRow>(
      `SELECT title, subjects, model, revid, answers
         FROM workbench.subject_line_checks
        WHERE wiki = $1 AND title = ANY($2::text[]) AND question = $3`,
      [wiki, [...titles], LINE_QUESTION_VERSION],
    );
    // A revision id is an int8, which arrives as a string.
    return new Map(rows.map(({ title, subjects, model, revid, answers }) => [lineKey({ title, items: subjects, model }), { revid: Number(revid), answers }]));
  },
  async keep({ wiki, title, items, model }, { revid, answers }) {
    await pool.query(
      `INSERT INTO workbench.subject_line_checks (wiki, title, subjects, model, question, revid, answers)
       VALUES ($1, $2, $3::varchar[], $4, $5, $6, $7::jsonb)
       ON CONFLICT (wiki, title, subjects, model, question)
       DO UPDATE SET revid = EXCLUDED.revid, answers = EXCLUDED.answers, asked_at = now()`,
      [wiki, title, keptItems(items), model, LINE_QUESTION_VERSION, revid, JSON.stringify(answers)],
    );
  },
};
