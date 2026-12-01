/**
 * The two answers to one row of a held card (#722).
 *
 * One answer per fact, not one for the whole proposal: run 68 wants to drop
 * "(Phase II)" from Getbol's name, rewrite its description for the 2026
 * extension and replace its photograph, and one pair of buttons for all of it
 * is all of it or none of it. The only way to refuse a single field would then
 * be to edit it by hand — which *claims* it, a statement about whose value it
 * is rather than about this value, and one that outlives the question.
 *
 * So the answer sits in its own column, once per fact — the shape the conflict
 * card has had since #516, because it is the same decision: two versions of one
 * fact, and a person choosing between them. **A key inside the source's data is
 * a fact** and carries its own two buttons (ADR-0039, which narrows ADR-0038
 * decision 1 for exactly this): answered with the field it belongs to and
 * never on its own, a site's inscription criteria fold together with a picture
 * credit nobody has checked. So is one language
 * of the local-names map (#728), which folded Getbol's corrected Korean name
 * together with the English one a curator had no view on.
 *
 * Every fact a run records names itself. The cell spans only where a key's value
 * is an object the vocabulary cannot draw, split into rows that carry one field,
 * and there `FactTable`'s `Answers all N.` says so.
 *
 * Neither button is a primary. The card's premise is that readers keep what they
 * can see until somebody says otherwise, and colouring one answer would make the
 * screen recommend the other.
 */

import { Button, Stack } from '@mui/material';
import type { HeldSelectionPart } from '../../api/curation';
import type { FactSubject } from './factRows';
import { CHANGE_ANSWERS } from './selection/answerWords';

/** What a curator answered: rows of the object's own, rows of its parts, or both. */
export interface HeldSelection {
  fields?: string[];
  parts?: HeldSelectionPart[];
}

/**
 * One fact of one subject, as a selection the server can match.
 *
 * The object's group names the field and nothing else. A part's carries the pair
 * the record identifies it by — the reference and the name the run stored, which
 * is what it was called *before* the run — echoed back exactly as the queue gave
 * them: neither half is an identity on its own, since a reference is shared by
 * the components of a serial site listed once per country, and a name is not
 * unique either.
 */
export function heldSelectionFor(subject: FactSubject, field: string): HeldSelection {
  if (!subject.part) return { fields: [field] };
  return { parts: [{ ...subject.part, fields: [field] }] };
}

/** Every held field of the card, the object's and its parts', as one refusal. */
export function wholeHeldSelection(
  proposed: readonly { field: string }[],
  parts: readonly { kind: HeldSelectionPart['kind']; item: { ref: string | null; name: string | null }; fields: readonly { field: string }[] }[],
): HeldSelection {
  return {
    ...(proposed.length > 0 ? { fields: proposed.map(f => f.field) } : {}),
    ...(parts.length > 0 ? {
      parts: parts.map(part => ({
        kind: part.kind, ref: part.item.ref, name: part.item.name, fields: part.fields.map(f => f.field),
      })),
    } : {}),
  };
}

/**
 * The answer column's two buttons for one fact.
 *
 * "Keep current" writes nothing at all — the stored value has already won every run
 * since the gate first held this one — and settles the question for that value,
 * so a source that comes back with something different is heard again. "Use
 * proposed" writes that value and leaves the rest of the card open.
 *
 * A picture's answer is its credit's too, an object's as well as a work's
 * (ADR-0039): the server widens the selection across the pair
 * (`heldSelection.ts`), and the table draws the pair as the one picture row
 * these buttons stand beside (`rowsFor`, `factRows.ts`), each side's picture
 * over that side's credit.
 */
export function HeldAnswer({ subject, field, busy, onPublish, onRefuse, inLine = false }: {
  subject: FactSubject;
  field: string;
  busy: boolean;
  /** Side by side under a question, rather than stacked in a table's answer column. */
  inLine?: boolean;
  onPublish: (selection: HeldSelection) => void;
  onRefuse: (selection: HeldSelection) => void;
}) {
  const selection = heldSelectionFor(subject, field);
  return (
    <Stack direction={inLine ? 'row' : 'column'} spacing={inLine ? 1 : 0.5}>
      {/* Current first, as on every change card (#2650). "Current", not
          "mine": nobody wrote the value readers are looking at — it is what
          the source said last time — so a word implying the curator's
          authorship would be false on every one of these cards. */}
      <Button size="small" variant="outlined" color="inherit" disabled={busy} onClick={() => onRefuse(selection)}>
        {CHANGE_ANSWERS.keep}
      </Button>
      <Button size="small" variant="outlined" color="inherit" disabled={busy} onClick={() => onPublish(selection)}>
        {CHANGE_ANSWERS.use}
      </Button>
    </Stack>
  );
}
