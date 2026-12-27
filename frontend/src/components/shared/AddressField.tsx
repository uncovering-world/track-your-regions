/**
 * A place's address in the curation dialog (ADR-0312): the line readers are
 * shown, in a field of the dialog's form, saved with it. An address the map
 * gave carries the map's credit here too, until it is typed over.
 *
 * Under an address a curator typed, or took away, stands the way to hand it
 * back, saved at once: the place then shows what its sources give, or nothing
 * where they give none.
 */

import { useId, useRef } from 'react';
import { Box, TextField, Typography } from '@mui/material';
import type { ExperienceDetail } from '../../api/experiences';
import { editExperience } from '../../api/curation';
import type { FieldProps } from '../../hooks/useEditForm';
import type { ReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from './AnswerButton';
import { OsmCreditLink } from './OsmCreditLink';

interface AddressFieldProps {
  experienceId: number;
  /** The form's props for the field. */
  field: FieldProps<string>;
  /** Whether the curator has changed the line since it was read. */
  dirty: boolean;
  /** The place's own read; the field waits for it, since an unread address is not an empty one. */
  detail: Pick<ExperienceDetail, 'address' | 'address_typed'> | undefined;
  /** The answer that hands the address back, whose refusal is said here. */
  answer: ReviewAnswer;
  /** An answer of the dialog is being saved. */
  busy: boolean;
  onHandedBack: () => void;
}

export function AddressField({ experienceId, field, dirty, detail, answer, busy, onHandedBack }: AddressFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const whoseId = useId();
  const handBack = () => answer.press({
    send: () => editExperience(experienceId, { address: null }),
    onSaved: () => {
      onHandedBack();
      // The button goes once the place is read again, and the focus with it.
      input.current?.focus();
    },
  });
  return (
    <Box>
      <TextField label="Address" {...field} inputRef={input} disabled={!detail} fullWidth size="small" />
      {detail?.address?.from_map && !dirty && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mx: 1.75 }}>
          <OsmCreditLink />
        </Typography>
      )}
      {detail?.address_typed && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, rowGap: 0.5, mt: 0.5, mx: 1.75 }}>
          <Typography id={whoseId} variant="caption" color="text.secondary">
            {detail.address ? 'A curator wrote it, so no run changes it.' : 'A curator took it away, so no run fills it in.'}
          </Typography>
          <AnswerButton size="small" variant="outlined" busy={busy} onClick={handBack} aria-describedby={whoseId}>
            Use the sources’ address
          </AnswerButton>
        </Box>
      )}
      <AnswerRefusal reason={answer.refusal} />
    </Box>
  );
}
