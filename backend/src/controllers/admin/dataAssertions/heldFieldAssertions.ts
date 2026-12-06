/**
 * The Catalogue Checks over the fields a run held for a curator (#2695).
 *
 * Every field a run proposes carries what it was read from and when
 * (`fieldEvidence.ts`, #2650), and the review card names it beside the two
 * values. A held field without it asks a curator to choose between two values
 * with nothing to check either against, so each such row is a run's writer that
 * forgot to say where it looked, not a curator's work.
 *
 * Asked of the proposals still waiting, as the queue asks them
 * (`heldWaitingSql`, `heldFieldAnsweredSql`): a proposal a curator has answered,
 * or one a later run replaced, is on no card any more.
 */

import { MEMBERSHIPS } from '../../../db/membership.js';
import { CHANGE_FIELDS } from '../../../db/changeFields.js';
import { heldWaitingSql } from '../../experience/waitingCounts.js';
import { heldFieldAnsweredSql } from '../../experience/heldDecisions.js';
import { count, text } from './assertion.js';
import type { CatalogueAssertion } from './assertion.js';

const heldFieldWithoutEvidence: CatalogueAssertion = {
  id: 'held-field-without-evidence',
  area: 'places',
  title: 'A held proposal that does not say what it was read from',
  kind: 'invariant',
  meaning:
    'A run held a change to a place for a curator without saying where it read the new value. '
    + 'The review card shows a dash where the source should be, so the curator cannot check it. '
    + 'A developer names that field\'s source in fieldEvidence.ts, and the next run carries it.',
  sql: `SELECT DISTINCT e.id AS experience_id, e.name AS experience_name, cf.field, ch.sync_log_id
          FROM experiences e
          JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
          JOIN experience_sync_changes ch ON ch.experience_id = e.id
                                         AND ch.sync_log_id = m.pending_change_sync_log_id
          JOIN ${CHANGE_FIELDS} cf ON cf.change_id = ch.id
         WHERE ${heldWaitingSql('e', 'm')}
           AND cf.held AND cf.evidence IS NULL
           AND NOT ${heldFieldAnsweredSql('ch.experience_id', 'ch.sync_log_id')}
         ORDER BY e.name, cf.field`,
  describe: row =>
    `${text(row, 'experience_name')}: run ${count(row, 'sync_log_id')} holds a new ${text(row, 'field')} `
    + `without saying where it read it (experience ${count(row, 'experience_id')})`,
};

export const heldFieldAssertions: CatalogueAssertion[] = [heldFieldWithoutEvidence];
