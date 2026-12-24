/**
 * A museum's works that left, as review rows (#2622, mock C2): one row per
 * work whose time at the museum a run read anew, in the table a place's own
 * fields are asked in (`FieldTable`). The Gardner's card asks two: *The
 * Concert*, "Here | Left 18 March 1990 | Wikidata, The Concert, location
 * (P276), ended | Keep it here, It left", and *The Storm on the Sea of
 * Galilee*, read from its collection (P195).
 *
 * "It left" puts the work in the museum's "No longer here"; "Keep it here"
 * settles the question for this reading, and the run asks again only when the
 * source reads another.
 */

import { Box, Stack, Typography } from '@mui/material';
import type { HeldPart } from '../../api/reviewQueue';
import { creatorsBrief } from '../../utils/creatorList';
import { AnswerCell, cell, FieldTable, PROPOSED_TINT, ReadFromList } from './FieldRows';
import { linkAnswerWords, linkPeriodsOf, linkReadFrom, linkSideWords, type LinkPeriodValue } from './leftWorkWords';
import { SMALL, STACKED, STACKED_ROW, StackLabel } from './stackedRows';

/** One side's value in its tint, the note under it. */
function Side({ periods, proposed }: { periods: readonly LinkPeriodValue[]; proposed: boolean }) {
  const { value, note } = linkSideWords(periods);
  return (
    <Box sx={{ minWidth: 0, flex: 1 }}>
      <Box sx={{ display: 'inline-block', px: 1, py: 0.25, borderRadius: 1, bgcolor: proposed ? PROPOSED_TINT : 'action.hover' }}>
        <Typography variant="body2" component="span">{value}</Typography>
      </Box>
      {note && <Typography variant="body2" color="text.secondary" component="div" sx={{ ...SMALL, mt: 0.5 }}>{note}</Typography>}
    </Box>
  );
}

export function LeftWorkRows({ parts, field, busy, onKeep, onTake }: {
  /** The museum's held works, each with its periods field among its fields. */
  parts: readonly HeldPart[];
  /** The field the periods are asked under. */
  field: string;
  busy: boolean;
  onKeep: (part: HeldPart) => void;
  onTake: (part: HeldPart) => void;
}) {
  return (
    <FieldTable>
      {parts.map((part) => {
        const change = part.fields.find(f => f.field === field);
        if (!change) return null;
        const now = linkPeriodsOf(change.old);
        const proposed = linkPeriodsOf(change.new);
        const name = part.storedName ?? part.item.name ?? part.item.ref ?? 'an unnamed work';
        const makers = creatorsBrief(part.artists, part.attributedArtists, part.artistsCurated ?? false);
        const words = linkAnswerWords(now, proposed);
        return (
          <Box component="tr" key={`${part.item.ref ?? ''}:${part.item.name ?? ''}`} sx={{ [STACKED]: STACKED_ROW }}>
            <Box component="th" scope="row" sx={{ ...cell, fontWeight: 600 }}>
              <Stack sx={{ minWidth: 0 }}>
                <Typography variant="body2" component="span" sx={{ fontWeight: 600, fontStyle: 'italic' }}>{name}</Typography>
                {makers && <Typography variant="body2" color="text.secondary" component="span" sx={SMALL}>{makers}</Typography>}
              </Stack>
            </Box>
            <Box component="td" sx={cell}>
              <StackLabel>Now</StackLabel>
              <Side periods={now} proposed={false} />
            </Box>
            <Box component="td" sx={cell}>
              <StackLabel>Proposed</StackLabel>
              <Side periods={proposed} proposed />
            </Box>
            <Box component="td" sx={cell}>
              <StackLabel>From</StackLabel>
              <ReadFromList sources={linkReadFrom({ ref: part.item.ref, name }, proposed)} />
            </Box>
            <AnswerCell words={words} busy={busy} onKeep={() => onKeep(part)} onTake={() => onTake(part)} />
          </Box>
        );
      })}
    </FieldTable>
  );
}
