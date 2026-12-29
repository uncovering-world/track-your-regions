/**
 * The search a curator adds a part with, or the whole a place is a part of
 * (#2118). Empty, it offers the places nearest the whole's parts — or the
 * place itself while it has none, the three works near the Brâncuși ensemble
 * — and, for a whole, the wholes near the place; typed, the places so named,
 * nearest first. Each says how near it stands, whether Wikidata names it a
 * part, and whether it waits for a curator. One that cannot be chosen says
 * why, and one far from every part asks the curator to check it is the place
 * meant. The series card picks *the same place as …* with it (`same`): the
 * place picked reads *Chosen*, and the card's one Save records it.
 */

import { useState } from 'react';
import { Alert, Box, Button, Chip, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import SearchIcon from '@mui/icons-material/Search';
import { useQuery } from '@tanstack/react-query';
import { findPartCandidates, type PartCandidate, type PartSearchRole } from '../../../api/parts';
import { ApiError } from '../../../api/fetchUtils';
import { queryKeys } from '../../../api/queryKeys';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { DenseThumbnail } from '../../shared/DenseThumbnail';
import { FAR_M, aboutLine, placeLine, takenLine } from './partWords';

/** What a candidate's button says: *Chosen* once picked, else the pick's own word, *Put it back* or *Add*. */
function buttonLabel(candidate: PartCandidate, chosen: boolean, chooseLabel: string | undefined): string {
  if (chosen) return 'Chosen';
  if (chooseLabel) return chooseLabel;
  return candidate.kept_out ? 'Put it back' : 'Add';
}

export function Candidate({ candidate, role, selfName, pending, onChoose, chooseLabel, chosen = false }: {
  candidate: PartCandidate;
  role: PartSearchRole;
  selfName: string;
  pending: boolean;
  onChoose: (candidate: PartCandidate) => void;
  chooseLabel?: string;
  /** The place a pick chose, which a Save then records: it reads *Chosen*. */
  chosen?: boolean;
}) {
  const taken = takenLine(candidate, role, selfName);
  const refused = candidate.taken !== null && candidate.taken !== 'already';
  const far = candidate.distance_m !== null && candidate.distance_m > FAR_M;
  const near = aboutLine(candidate, role);
  return (
    <Box
      sx={{
        py: 1, borderTop: 1, borderColor: 'divider', opacity: candidate.taken ? 0.7 : 1,
        bgcolor: (theme) => (chosen ? alpha(theme.palette.primary.main, 0.06) : undefined),
      }}
    >
      {/* On a phone a long button takes a line of its own, under what the row says. */}
      <Stack direction="row" spacing={1.25} useFlexGap alignItems="flex-start" sx={{ flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
        <DenseThumbnail imageUrl={candidate.place.image_url} title={candidate.place.name} credit={candidate.place.image_credit} reserve />
        <Box sx={{ flex: '1 1 0', minWidth: { xs: 100, sm: 0 } }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{candidate.place.name}</Typography>
          <Typography variant="caption" color="text.secondary" display="block">{placeLine(candidate.place)}</Typography>
          {near && <Typography variant="caption" color="text.secondary" display="block">{near}</Typography>}
          <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: 'wrap', '&:empty': { display: 'none' } }}>
            {candidate.place.waiting && <Chip size="small" variant="outlined" color="warning" label="Waiting for a curator" />}
            {candidate.taken === 'already' && <Chip size="small" variant="outlined" label={taken} />}
            {candidate.kept_out && <Chip size="small" variant="outlined" label="Kept out by a curator" />}
            {candidate.also_part_of && (
              <Chip size="small" variant="outlined" label={`Also part of ${candidate.also_part_of}`} />
            )}
          </Stack>
          {refused && <Typography variant="caption" color="error" display="block" sx={{ mt: 0.5 }}>{taken}</Typography>}
          {!candidate.taken && far && (
            <Alert severity="warning" sx={{ py: 0, mt: 0.5 }}>
              {candidate.near_name ? 'Far from every part.' : 'Far from this place.'} Check it is the place you mean.
            </Alert>
          )}
        </Box>
        {!candidate.taken && (
          <Button
            size="small" variant="outlined" color={chosen ? 'inherit' : 'primary'} aria-pressed={chosen ? true : undefined}
            disabled={pending} onClick={() => onChoose(candidate)} sx={{ flexShrink: 0, ml: 'auto' }}
          >
            {buttonLabel(candidate, chosen, chooseLabel)}
          </Button>
        )}
      </Stack>
    </Box>
  );
}

/** Why nothing is found: the server's own sentence where it refused the search, as for a place readers are not shown (#3022). */
const searchRefusal = (error: unknown): string =>
  (error instanceof ApiError && error.status === 409 && error.sentence) || 'The search failed. Try again in a moment.';

export function PartSearch({ experienceId, selfName, role, pending, onChoose, chooseLabel, prompt, chosenId, leaveOut, autoFocus = false }: {
  experienceId: number;
  /** The place the parts are set of, as a refusal names it. */
  selfName: string;
  /** `part`: places to add as its parts; `whole`: wholes to add it to; `same`: the place it is the same place as; `stead`: the one that stands in its stead, or stood in its place (#3022). */
  role: PartSearchRole;
  pending: boolean;
  onChoose: (candidate: PartCandidate) => void;
  /** What a candidate's button says, where choosing it is not an add: *Move the line here* (#2527). */
  chooseLabel?: string;
  /** The search box's prompt, where it is not an add. */
  prompt?: string;
  /** The place picked, where a Save records the pick: it reads *Chosen*. */
  chosenId?: number | null;
  /** Places listed above the search already, as a group's offered parts, which it leaves out. */
  leaveOut?: ReadonlySet<number>;
  /** The search opened at a button's press: the box takes the focus the button had. */
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState('');
  const asked = useDebouncedValue(q.trim(), 300);
  const named = asked.length >= 2 ? asked : '';
  const found = useQuery({
    queryKey: queryKeys.curation.partCandidates(experienceId, role, named),
    queryFn: () => findPartCandidates(experienceId, role, named),
  });
  const candidates = (found.data?.candidates ?? []).filter(candidate => !leaveOut?.has(candidate.place.id));
  const placeholder = prompt ?? (role === 'part' ? 'Add a part: find a place by name' : 'Add it to a whole: find the whole by name');
  let heading: string | null = null;
  if (!named && candidates.length > 0) heading = role === 'whole' ? 'Wholes near it' : 'Near it';

  return (
    <Box>
      <TextField
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        size="small"
        fullWidth
        inputProps={{ 'aria-label': placeholder, maxLength: 100 }}
        InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
      />
      {heading && (
        <Typography variant="overline" color="text.secondary" display="block" sx={{ mt: 1, lineHeight: 1.5 }}>{heading}</Typography>
      )}
      {named && found.isSuccess && candidates.length === 0 && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
          No place in the catalogue is called “{named}”. Check the spelling, or try its local name.
        </Typography>
      )}
      {found.isError && <Alert severity="error" sx={{ py: 0, mt: 1 }}>{searchRefusal(found.error)}</Alert>}
      {candidates.map(candidate => (
        <Candidate
          key={candidate.place.id}
          candidate={candidate}
          role={role}
          selfName={selfName}
          pending={pending}
          onChoose={onChoose}
          chooseLabel={chooseLabel}
          chosen={candidate.place.id === chosenId}
        />
      ))}
    </Box>
  );
}
