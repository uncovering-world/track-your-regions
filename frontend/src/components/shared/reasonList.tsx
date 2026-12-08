/**
 * The list of reasons an act or an answer gives (#863), as every reason
 * control draws it: the reason codes a query groups by
 * (`CURATION_REASON_CODES`), offered in the curator's words
 * (`CURATION_REASON_WORDS`), in a pop-up list rather than a row of chips, so
 * a card keeps one control per answer. "Other…" sits last, after a divider,
 * and is the one line that asks for words; they are optional, since "other"
 * alone already says no listed reason fits.
 *
 * A pick only chooses: `ReasonPick` and `ReasonedButton` (`ReasonPick.tsx`)
 * draw the list, and a button that says what it records records it (#2673,
 * #2676). The list is MUI's `Menu`: the arrow keys move between the lines,
 * Enter takes one and Escape closes it.
 */

import { useState } from 'react';
import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, ListSubheader, Menu, MenuItem, TextField,
  type ButtonProps,
} from '@mui/material';
import { CURATION_REASON_WORDS, type CurationReasonCode } from '@tyr/shared/curationLog';

/** What "Other…" asks for, and the most a note holds, as every act's `note` takes it. */
const OTHER_WORDS_LABEL = 'A few words';
const NOTE_MAX = 1000;

/** What a pick from one surface's list hands its act: the reason, and the words where "Other…" was picked. */
export interface Reasoned<L extends readonly CurationReasonCode[]> {
  reasonCode: L[number];
  note?: string;
}

/** The words a reason reads in on this surface: its own, else the shared ones. */
export function reasonWords<C extends CurationReasonCode>(code: C, named?: Partial<Record<C, string>>): string {
  return named?.[code] ?? CURATION_REASON_WORDS[code];
}

/**
 * The list of reasons and the "Other…" words, as every reason control draws
 * them: `open` shows the list under a button, `askWords` asks for the words
 * of "Other…" alone, `element` is the list and the words' dialog, and
 * `onPick` takes the reason picked, with the words where "Other…" was.
 */
export function useReasonList<C extends CurationReasonCode>({
  reasons, heading, words: named, title, confirm, confirmColor, onPick,
}: {
  reasons: readonly C[];
  heading?: string;
  words?: Partial<Record<C, string>>;
  /** The words' dialog's title. */
  title: string;
  /** The words' dialog's button. */
  confirm: string;
  confirmColor: ButtonProps['color'];
  onPick: (reasonCode: C | 'other', note?: string) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  const listed = reasons.filter((code): code is Exclude<C, 'other'> => code !== 'other');

  const choose = (code: C) => {
    setAnchor(null);
    onPick(code);
  };
  const askWords = () => {
    setAnchor(null);
    setTyped('');
    setAsking(true);
  };
  const confirmOther = () => {
    setAsking(false);
    onPick('other', typed.trim() || undefined);
  };

  const element = (
    <>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        {/* A heading longer than the reasons wraps rather than widening the list. */}
        {heading && (
          <ListSubheader sx={{ lineHeight: 1.5, py: 1, maxWidth: 300, whiteSpace: 'normal' }}>{heading}</ListSubheader>
        )}
        {listed.map(code => (
          <MenuItem key={code} onClick={() => choose(code)}>{reasonWords(code, named)}</MenuItem>
        ))}
        {listed.length > 0 && <Divider />}
        <MenuItem onClick={askWords}>{CURATION_REASON_WORDS.other}…</MenuItem>
      </Menu>
      <Dialog open={asking} onClose={() => setAsking(false)} fullWidth maxWidth="xs">
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            margin="dense"
            label={OTHER_WORDS_LABEL}
            helperText="Optional, kept in the place's history."
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            // An IME confirms its conversion with Enter too; only an Enter outside a composition acts.
            // Safari ends the composition before that keydown, which then carries keyCode 229.
            onKeyDown={(event) => {
              const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
              if (event.key === 'Enter' && !composing) confirmOther();
            }}
            slotProps={{ htmlInput: { maxLength: NOTE_MAX } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAsking(false)}>Cancel</Button>
          <Button variant="contained" color={confirmColor === 'inherit' ? 'primary' : confirmColor} onClick={confirmOther}>
            {confirm}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
  return { open: (at: HTMLElement) => setAnchor(at), askWords, expanded: anchor !== null, element };
}
