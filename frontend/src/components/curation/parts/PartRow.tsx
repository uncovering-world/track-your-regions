/**
 * One row of the dialog's *Parts* or *Part of* section (#2118): the other place,
 * whose word makes it a part, and the curator's way to take it out or put it
 * back.
 *
 * Taking out asks first and says what it does: a place a source still names
 * (UNESCO's list, a Wikidata statement) is kept out, and no later run puts it
 * back; one only a curator named simply leaves. A kept-out row stays, greyed,
 * at the foot of the list with *Put it back*.
 *
 * A part that holds a line of UNESCO's list also offers *Replace with…*
 * (#2527): the line is held by the wrong place, as Thessaloniki's "Rotunda" is
 * by the Arch of Galerius and Rotunda, and the curator picks the place it
 * names; the line and its count move there in one act, with the line's own
 * point where it has one. Such a row also says when the part joined the List,
 * and lets the curator correct it (`PartListing`, #2662).
 */

import { useState } from 'react';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import { alpha, type Theme } from '@mui/material/styles';
import type { PartCandidate, PartRow as Row } from '../../../api/parts';
import { DenseThumbnail } from '../../shared/DenseThumbnail';
import { PartListing } from './PartListing';
import { PartSearch } from './PartSearch';
import { claimLines, keptOutLine, placeLine, sourceNames } from './partWords';
import { NamedPlace } from '../../shared/PlaceTitle';

/** What a row outside the caller's scope says in place of its buttons. */
const ANSWERED_ELSEWHERE = 'Outside the regions you curate';

/** A row's buttons, beside what it says; on a phone they take a line of their own under it. */
const ROW_ACTIONS = {
  direction: { xs: 'row', sm: 'column' }, spacing: 0.5, useFlexGap: true,
  sx: { flexShrink: 0, width: { xs: '100%', sm: 'auto' }, justifyContent: { xs: 'flex-end', sm: 'flex-start' } },
} as const;

/** The row's ground: tinted while it asks, greyed once kept out. */
function rowGround(theme: Theme, asking: boolean, keptOut: boolean): string | undefined {
  if (asking) return alpha(theme.palette.error.main, 0.05);
  return keptOut ? theme.palette.action.hover : undefined;
}

export function PartRow({ row, wholeId, wholeName, partId, partName, side, regionId, pending, onTakeOut, onPutBack, onReplace, onDated }: {
  row: Row;
  /** The whole the row is in: the place whose list the line is of. */
  wholeId: number;
  /** The whole the row is in, as the take-out names it. */
  wholeName: string;
  /** The part of the pair: the row's place, or the dialog's own. */
  partId: number;
  partName: string;
  /** `parts`: the row is a part of this place; `wholes`: a whole this place is a part of. */
  side: 'parts' | 'wholes';
  /** The region the curator has open. */
  regionId: number | null;
  pending: boolean;
  onTakeOut: (note: string) => void;
  onPutBack: () => void;
  /** Move the row's list line to the place chosen, in one act; offered on a part that holds a line. */
  onReplace?: (to: PartCandidate) => void;
  /** The line's dates on the List were corrected. */
  onDated: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [note, setNote] = useState('');
  const line = side === 'parts' && row.standing && row.in_scope && onReplace ? row.list : null;
  const keptOut = !row.standing;
  const named = sourceNames(row);
  const source = row.list ? 'UNESCO’s list' : 'Wikidata';
  const from = side === 'parts' ? 'this whole' : wholeName;
  const leaving = named
    ? `It leaves ${from} and its visit count now. ${source} still names it, so later runs keep it out until it is put back here.`
    : `No source names it, so it simply leaves ${from}. Visits to it stay with the place.`;

  return (
    <Box
      sx={{
        p: 1.25, borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 },
        bgcolor: (theme) => rowGround(theme, asking, keptOut),
      }}
    >
      <Stack direction="row" spacing={1.25} useFlexGap alignItems="flex-start" sx={{ flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
        <DenseThumbnail imageUrl={row.place.image_url} title={row.place.name} credit={row.place.image_credit} reserve />
        <Box sx={{ flex: '1 1 0', minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, color: keptOut ? 'text.secondary' : undefined }}>
            {row.place.name}
          </Typography>
          <Typography variant="caption" color="text.secondary" display="block">
            {placeLine(row.place)}
            {row.place.waiting && <Box component="span" sx={{ color: 'warning.main' }}> · waiting for a curator</Box>}
          </Typography>
          {claimLines(row).map(line => (
            <Typography key={line} variant="caption" display="block" color={line.startsWith('Added') ? 'success.main' : 'text.secondary'}>
              {line}
            </Typography>
          ))}
          {row.list && !keptOut && (
            <PartListing
              placeId={side === 'parts' ? wholeId : partId} wholeId={wholeId} wholeName={wholeName} partId={partId} partName={partName}
              line={row.list} canChange={row.in_scope} regionId={regionId} onSaved={onDated}
            />
          )}
          {keptOut && (
            <>
              <Typography variant="caption" display="block" color="warning.main">{keptOutLine(row)}</Typography>
              {named && (
                <Typography variant="caption" display="block" color="text.secondary">
                  {source} still names it. Later runs keep it out.
                </Typography>
              )}
            </>
          )}
          {!row.in_scope && (
            <Typography variant="caption" color="text.secondary" display="block">{ANSWERED_ELSEWHERE}</Typography>
          )}
          {row.curator?.note && (
            <Typography variant="caption" color="text.secondary" display="block" sx={{ fontStyle: 'italic' }}>
              “{row.curator.note}”
            </Typography>
          )}
        </Box>
        {keptOut && row.in_scope && (
          <Stack {...ROW_ACTIONS}>
            <Button size="small" variant="outlined" disabled={pending} onClick={onPutBack}>Put it back</Button>
          </Stack>
        )}
        {!keptOut && !asking && !replacing && row.in_scope && (
          <Stack {...ROW_ACTIONS}>
            {line && (
              <Button size="small" variant="outlined" onClick={() => setReplacing(true)}>Replace with…</Button>
            )}
            <Button size="small" variant="outlined" color="error" onClick={() => setAsking(true)}>Take out…</Button>
          </Stack>
        )}
      </Stack>

      {replacing && line && onReplace && (
        <Stack spacing={1.25} sx={{ mt: 1.25 }}>
          <Typography variant="body2">
            UNESCO’s list names the line {line.reference}{line.name ? ` “${line.name}”` : ''} here. Choose the place the
            line names: the line and its count move there, and <NamedPlace name={row.place.name} /> leaves <NamedPlace name={wholeName} />.
          </Typography>
          <PartSearch
            experienceId={wholeId}
            selfName={wholeName}
            role="line"
            pending={pending}
            prompt="Find the place the line names"
            chooseLabel="Move the line here"
            onChoose={(to) => { onReplace(to); setReplacing(false); }}
          />
          <Box>
            <Button size="small" disabled={pending} onClick={() => setReplacing(false)}>Cancel</Button>
          </Box>
        </Stack>
      )}

      {asking && (
        <Stack spacing={1.25} sx={{ mt: 1.25 }}>
          <Typography variant="body2">{leaving}</Typography>
          <TextField
            label="Why"
            helperText="Optional, kept in both places’ history"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            size="small"
            fullWidth
            inputProps={{ maxLength: 1000 }}
          />
          <Stack direction="row" spacing={1}>
            <Button
              size="small" variant="contained" color="error" disabled={pending}
              onClick={() => { onTakeOut(note.trim()); setAsking(false); setNote(''); }}
            >
              Take out of {from}
            </Button>
            <Button size="small" disabled={pending} onClick={() => { setAsking(false); setNote(''); }}>Cancel</Button>
          </Stack>
        </Stack>
      )}
    </Box>
  );
}
