import { describe, expect, it } from 'vitest';
import { heldWaitingSql } from '../../experience/waitingCounts.js';
import { heldFieldAnsweredSql } from '../../experience/heldDecisions.js';
import { heldFieldAssertions } from './heldFieldAssertions.js';

const collapse = (sql: string) => sql.replace(/\s+/g, ' ');
const [rule] = heldFieldAssertions;

describe('held-field-without-evidence (#2695)', () => {
  it("asks the queue's own question of the run's held field rows", () => {
    const sql = collapse(rule.sql);
    // Waiting as the queue's card counts it, through the membership's pointer.
    const waiting = collapse(heldWaitingSql('e', 'm'));
    expect(sql).toContain(waiting);
    // What the rule asks of the field row itself, read with the queue's fragment
    // taken out, since that fragment spells both conditions for its own rows.
    const own = sql.replace(waiting, '');
    expect(own).toContain('ch.sync_log_id = m.pending_change_sync_log_id');
    // A field the curator answered has left the card.
    expect(own).toContain(`NOT ${collapse(heldFieldAnsweredSql('ch.experience_id', 'ch.sync_log_id'))}`);
    expect(own).toContain('cf.held AND cf.evidence IS NULL');
  });

  it('is an invariant: every held field says where it was read', () => {
    expect(rule.kind).toBe('invariant');
  });

  it('says the row as a person would', () => {
    expect(rule.describe({
      experience_id: 954, experience_name: 'The Maison Carrée of Nîmes', field: 'imageUrl', sync_log_id: 1194,
    })).toBe('The Maison Carrée of Nîmes: run 1194 holds a new imageUrl without saying where it read it (experience 954)');
  });
});
