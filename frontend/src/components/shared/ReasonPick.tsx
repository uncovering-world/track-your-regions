/**
 * A reason chosen on the review page, which writes nothing (#2673). There a
 * menu or a choice only chooses, and one button records the answer, its label
 * saying what it records: "Save: open", "Keep it out: gone or not built".
 *
 * `ReasonPick` is the reason as a field of an answer: "How do you know?
 * [The place's own website says so ▾]". `ReasonedButton` is an act among a
 * card's other buttons: "Keep it out ▾" opens the list, and once a reason is
 * picked it reads [Keep it out: gone or not built][▾], its main part the one
 * that records and the ▾ the way to pick again. The list and its "Other…"
 * words are `useReasonList`'s (`reasonList.tsx`).
 */

import { useState, type ReactNode } from 'react';
import {
  Button, ButtonGroup, MenuItem, Stack, TextField, type ButtonProps,
} from '@mui/material';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import { CURATION_REASON_WORDS, type CurationReasonCode } from '@tyr/shared/curationLog';
import { reasonWords, useReasonList } from './reasonList';
import { AnswerSpinner, usePressedAnswer } from './AnswerButton';

/** A reason as picked: the code, and the curator's words where "Other…" was picked. */
export interface PickedReason<C extends CurationReasonCode> {
  reasonCode: C | 'other';
  note?: string;
}

/** What "Other…"'s words dialog confirms with where the pick only chooses. */
const CHOOSE_WORDS = 'Done';

/** A picked reason in the list's words, "Other" with the curator's words where they gave some. */
export function pickedWords<C extends CurationReasonCode>(picked: PickedReason<C>, words?: Partial<Record<C, string>>): string {
  if (picked.reasonCode === 'other') return picked.note ? `Other: ${picked.note}` : 'Other';
  return reasonWords(picked.reasonCode as C, words);
}

/**
 * The note an answer sends where its card has a note field beside the reason:
 * the words typed under "Other…" and the field's, joined where both were
 * typed so neither is lost; nothing where neither was.
 */
export function answerNote<C extends CurationReasonCode>(picked: PickedReason<C>, note: string): string | undefined {
  const words = [picked.note, note.trim()].filter((said): said is string => !!said);
  return words.length > 0 ? words.join(' — ') : undefined;
}

/** A picked reason as the tail of a button's label: "gone or not built", "another reason". */
export function reasonTail<C extends CurationReasonCode>(picked: PickedReason<C>, words?: Partial<Record<C, string>>): string {
  if (picked.reasonCode === 'other') return 'another reason';
  const said = reasonWords(picked.reasonCode as C, words);
  return said.charAt(0).toLowerCase() + said.slice(1);
}

/**
 * A question's own answers, right under it, as buttons that only choose:
 * "[Yes, closed] [No, it is open]". The one chosen is marked pressed; a pick
 * shows the fields that belong to that answer and records nothing, and the
 * card's one button records it. `children` follow on the same line: "Not
 * sure", the page to check.
 */
export function AnswerChoice<A extends string>({ label, value, onChange, answers, disabled = false, children }: {
  /** The question, which names the group for a screen reader. */
  label: string;
  value: A | '';
  onChange: (answer: A) => void;
  answers: ReadonlyArray<{ value: A; label: string }>;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap role="group" aria-label={label}>
      {answers.map((a) => (
        <ChoiceButton key={a.value} on={a.value === value} disabled={disabled} onClick={() => onChange(a.value)}>
          {a.label}
        </ChoiceButton>
      ))}
      {children}
    </Stack>
  );
}

/**
 * One answer that only chooses, in the one neutral style of them all, marked
 * pressed where it is the one chosen (#2703): the screen recommends none. For a
 * card whose answers are not all plain buttons, one that opens a list among them.
 */
export function ChoiceButton({ on, sx, ...props }: ButtonProps & { on: boolean }) {
  return (
    <Button
      {...props} variant="outlined" color="inherit" aria-pressed={on}
      sx={[{ textTransform: 'none' }, on ? { bgcolor: 'action.selected', borderColor: 'text.primary' } : {}, ...(Array.isArray(sx) ? sx : [sx])]}
    />
  );
}

/** "Not sure": nothing is written, and the card's next question opens. Without `onSkip` there is none. */
export function NotSure({ onSkip, busy, sx }: { onSkip?: () => void; busy: boolean; sx?: ButtonProps['sx'] }) {
  if (!onSkip) return null;
  return <Button variant="outlined" color="inherit" disabled={busy} onClick={onSkip} sx={[{ textTransform: 'none' }, ...(Array.isArray(sx) ? sx : [sx])]}>Not sure</Button>;
}

/** The one button's label: "Save" until an answer is picked, then what it records, "Save: open". */
export function saveLabel(records: string | null | undefined | ''): string {
  return records ? `Save: ${records}` : 'Save';
}

/**
 * The reason of an answer, as a pop-up list among the answer's other fields:
 * "How do you know? [Their website ▾]". "Other…" asks for the words first,
 * and keeps the reason picked before where they are cancelled.
 */
export function ReasonPick<C extends CurationReasonCode>({
  label, reasons, value, onChange, disabled = false, words,
}: {
  /** What the reason answers: "How do you know?". */
  label: string;
  reasons: readonly C[];
  value: PickedReason<C> | null;
  onChange: (picked: PickedReason<C>) => void;
  disabled?: boolean;
  words?: Partial<Record<C, string>>;
}) {
  const list = useReasonList({
    reasons, words, title: label, confirm: CHOOSE_WORDS, confirmColor: 'primary',
    onPick: (reasonCode, note) => onChange({ reasonCode, ...(note ? { note } : {}) }),
  });
  const listed = reasons.filter((code) => code !== 'other');
  return (
    <>
      <TextField
        select size="small" label={label} disabled={disabled} sx={{ minWidth: 220, maxWidth: 360 }}
        value={value?.reasonCode ?? ''}
        onChange={(event) => {
          const code = event.target.value as C;
          if (code !== 'other') onChange({ reasonCode: code });
        }}
        slotProps={{ select: { renderValue: () => (value ? pickedWords(value, words) : '') } }}
      >
        {listed.map((code) => <MenuItem key={code} value={code}>{reasonWords(code, words)}</MenuItem>)}
        {/* Its own click asks the words: the select reports no change when Other is picked again. */}
        <MenuItem value="other" onClick={list.askWords}>{CURATION_REASON_WORDS.other}…</MenuItem>
      </TextField>
      {list.element}
    </>
  );
}

/**
 * An act that says why, among a card's other buttons. Before a reason is
 * picked it is a ▾ that opens the list and records nothing; after, its main
 * part records the act with that reason, its label saying so.
 */
export function ReasonedButton<C extends CurationReasonCode>({
  label, reasons, onRecord, onPick, disabled = false, busy = false, color = 'inherit', variant = 'outlined', size, heading, words,
}: {
  /** The act: "Keep it out". */
  label: string;
  reasons: readonly C[];
  /** The act, taken with the reason picked; called only by the button that names it. */
  onRecord: (reasonCode: C | 'other', note?: string) => void;
  /** Told of each pick, where the card shows a field that belongs to the act. */
  onPick?: (picked: PickedReason<C>) => void;
  disabled?: boolean;
  /**
   * The card's answer is in flight (#2718): the button that recorded it works, with a spinner
   * beside its label, and is otherwise disabled like the card's other answers.
   */
  busy?: boolean;
  color?: ButtonProps['color'];
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  /** A line above the reasons saying what they are about, where the label does not. */
  heading?: string;
  words?: Partial<Record<C, string>>;
}) {
  const [picked, setPicked] = useState<PickedReason<C> | null>(null);
  const pressed = usePressedAnswer(busy);
  const list = useReasonList({
    reasons, heading, words, title: label, confirm: CHOOSE_WORDS, confirmColor: color,
    onPick: (reasonCode, note) => {
      const chosen = { reasonCode, ...(note ? { note } : {}) };
      setPicked(chosen);
      onPick?.(chosen);
    },
  });
  if (!picked) {
    return (
      <>
        <Button
          variant={variant} color={color} size={size} disabled={disabled || busy} endIcon={<ArrowDropDownIcon />}
          aria-haspopup="menu" aria-expanded={list.expanded} onClick={(event) => list.open(event.currentTarget)}
        >
          {label}
        </Button>
        {list.element}
      </>
    );
  }
  return (
    <>
      {/* Filled once it records something: the card's other answers stay as they were drawn. */}
      <ButtonGroup variant="contained" color={color} size={size} disabled={disabled || pressed.disabled}>
        <Button
          aria-busy={pressed.working || undefined}
          startIcon={pressed.working ? <AnswerSpinner /> : undefined}
          sx={pressed.working ? { cursor: 'progress' } : undefined}
          onClick={() => {
            if (pressed.working) return;
            pressed.mark();
            onRecord(picked.reasonCode, picked.note);
          }}
        >
          {label}: {reasonTail(picked, words)}
        </Button>
        <Button
          disabled={pressed.working}
          aria-label={`Change the reason (${label})`}
          aria-haspopup="menu" aria-expanded={list.expanded}
          onClick={(event) => list.open(event.currentTarget)}
        >
          <ArrowDropDownIcon />
        </Button>
      </ButtonGroup>
      {list.element}
    </>
  );
}
