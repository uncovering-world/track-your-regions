import { useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { setGroupCertification, type PlaceParts } from '../../../api/parts';
import { ApiError } from '../../../api/fetchUtils';
import { queryKeys } from '../../../api/queryKeys';
import { useReviewAnswer } from '../../../hooks/useReviewAnswer';

interface Choice {
  names: string[];
  proposed: number | null;
  omitted: string[];
  checked: boolean;
  onChange: (value: boolean) => void;
  busy: boolean;
}

/** The list is independent of the candidate picker's current filter and page. */
export function ProgressChoice({ names, proposed, omitted, checked, onChange, busy }: Choice) {
  return (
    <Box>
      <Typography variant="subtitle2">Visit progress · {names.length} places</Typography>
      <Typography variant="body2" sx={{ overflowWrap: 'anywhere', maxHeight: 128, overflow: 'auto' }}>
        {names.join(' · ')}
      </Typography>
      {(omitted.length > 0 || (proposed !== null && proposed !== names.length)) && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {proposed !== null && <>Wikidata named {proposed} parts. </>}
          Check any omitted or unresolved places before confirming this list.
          {omitted.length > 0 && (
            <Box sx={{ maxHeight: 96, overflow: 'auto', overflowWrap: 'anywhere' }}>{omitted.join(' · ')}</Box>
          )}
        </Alert>
      )}
      <FormControlLabel
        control={<Checkbox checked={checked} disabled={busy} onChange={event => onChange(event.target.checked)} />}
        label="This is the complete list of group members"
      />
      <Typography variant="body2" color="text.secondary">
        {checked ? `Visitors can see how many of these ${names.length} places they have visited. A change to the list removes the total.`
          : 'A visit to any member counts as a visit to the group. No total is shown.'}
      </Typography>
    </Box>
  );
}

export function EditProgress({ data }: { data: PlaceParts }) {
  const client = useQueryClient();
  const members = data.parts.filter(row => row.standing).map(row => row.place);
  const initial = data.certification?.certified ?? false;
  const [checked, setChecked] = useState(initial);
  // Its own scope: the dialog may be open over a card of the review page, whose refusal is not this answer's.
  const answer = useReviewAnswer({ placeId: data.experienceId, scope: 'certification' });
  const save = () => answer.press({
    send: () => setGroupCertification(data.experienceId, {
      members: members.map(member => member.id), certified: checked,
    }),
    onRefused: error => {
      if (error instanceof ApiError && error.status === 409) {
        setChecked(initial);
        void client.invalidateQueries({ queryKey: queryKeys.curation.placeParts(data.experienceId) });
      }
    },
    onSaved: () => { void client.invalidateQueries({ queryKey: queryKeys.curation.placePartsAll }); },
  });
  return (
    <Box sx={{ my: 1.5 }}>
      <ProgressChoice omitted={data.certification?.omitted ?? []} names={members.map(m => m.name)} proposed={data.certification?.proposed ?? null}
        checked={checked} onChange={setChecked} busy={answer.busy} />
      {checked !== initial && (
        <Button size="small" variant="contained" sx={{ mt: 1 }} disabled={answer.busy} onClick={save}>
          {checked ? 'Confirm complete list' : 'Remove visit total'}
        </Button>
      )}
      {answer.refusal && <Alert severity="error">{answer.refusal}</Alert>}
    </Box>
  );
}
