/**
 * The pieces every card in the review queue is built from.
 *
 * Its own module for one reason: the queue's sections are spread over several
 * files, grouped by what raises them — `ReviewQueue.tsx` for a run's own
 * observations, `WaitingToPublish.tsx` for what a gated source raises,
 * `WithdrawnPoints.tsx` for a verdict asked per point — and every one of them
 * draws the same header and describes values the same way. Importing those pieces from any one of the page files would
 * put a cycle between them, which `lint:circular` refuses and which reads as an
 * accident to the next person; a header duplicated per file would drift instead.
 *
 * Stated as a class and not a tally on purpose: the next card file is a section
 * added, not this sentence to renumber. It imports from here like the rest.
 */

import { Box, Typography, Stack } from '@mui/material';
import { STACK_CONTAINER, STACKED } from './stackedRows';

/**
 * Which place a card is about: the one head every card opens with (`CardHead`,
 * #2703), offered here so every card file imports its pieces from one module.
 */
export { CardHead as ItemHeader, partOfLead, type KindOfCard } from './CardHead';

/**
 * How a card's row of one thing and its answers lays out (#2735): the near places' pairs
 * (`MergeProposalsCard`) and a serial site's candidate items (`ComponentItemsCard`). The thing and its
 * facts take a room of their own (`body`, 16rem before it shrinks), and the answers stand beside it where
 * the card is wide enough for both. On a phone's width they wrap onto their own line under it, so the
 * thing's name keeps its width rather than being squeezed to a word a line beside them. On the
 * narrowest card they also wrap among themselves. Each card sets its own gap between the two.
 */
export const ANSWERED_ROW = {
  row: { direction: 'row', useFlexGap: true, flexWrap: 'wrap', rowGap: 1, alignItems: 'flex-start' },
  body: { flex: '1 1 16rem', minWidth: 0 },
  answers: { direction: 'row', useFlexGap: true, flexWrap: 'wrap', gap: 1 },
} as const;

/**
 * One labelled row of a queue card: what is waiting, and what it is called.
 *
 * Here rather than in either file that draws one, because the rows of a single
 * card are drawn from two now — the object's own held fields in
 * `WaitingToPublish`, its unread contents in `ArrivedTable` — and they stack in
 * the same column. The 56px label gutter is what lines them up, so it is one
 * decision: kept in two copies it would drift the first time a longer label
 * needed room, and nothing would fail.
 *
 * On a narrow card the label stands over its row instead (`stackedRows.tsx`): on a phone
 * the gutter would take almost a third of the card's width from the values.
 */
export function GatedRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box sx={STACK_CONTAINER}>
      <Stack
        direction="row"
        spacing={2}
        useFlexGap
        alignItems="flex-start"
        sx={{ [STACKED]: { flexDirection: 'column', alignItems: 'stretch', gap: 0.5 } }}
      >
        <Typography variant="caption" color="text.secondary" sx={{ minWidth: 56, pt: 0.25 }}>
          {label}
        </Typography>
        <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
      </Stack>
    </Box>
  );
}


// `describe()` lived here and cut every value at 120 characters. It is gone rather than
// tightened: on Aksum it turned a decision between 200 characters of a curator's text and
// 511 from the source into two ellipses, and the screen's whole purpose is to show what
// the decision rests on. `FactTable` renders both values whole and marks the difference.
