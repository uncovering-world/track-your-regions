/**
 * The founding of the institution a place is, in the curate dialog's Dates
 * section (#3174): "Change the founding…" or "Add a founding…", which opens the
 * one form of a dated fact (`useDatedFact`, ADR-0302) for the day it was
 * founded, or no founding at all for a place read as an institution that is
 * not one. The Gemäldegalerie was founded in 1830. The founding itself is a
 * line of the section's dates.
 *
 * It is offered where a founding is held, to change or take off, and where the
 * read says one may be added: a bridge or a square is not founded.
 */

import { Button } from '@mui/material';
import { useDatedFact, type DatedFactProps } from './useDatedFact';

export function FoundingEdit(props: DatedFactProps) {
  const edit = useDatedFact('founded', props);
  const held = edit.unread ? undefined : edit.held.at(0);
  const period = held?.periods.at(0) ?? null;
  return (
    <>
      {held && (period || held.addable) && (
        <Button size="small" variant="text" disabled={edit.busy} onClick={() => edit.open(held, period)}>
          {period ? 'Change the founding…' : 'Add a founding…'}
        </Button>
      )}
      {edit.refused}
      {edit.form}
    </>
  );
}
