/**
 * The pieces every card in the review queue is built from.
 *
 * Its own module for one reason: the queue's sections are spread over several
 * files, grouped by what raises them — `ReviewQueue.tsx` for a run's own
 * observations, `WaitingToPublish.tsx` for what a gated source raises,
 * `WithdrawnPoints.tsx` for a verdict asked per point — and every one of them
 * draws the same header, describes values the same way and reports a refusal in
 * the same sentence. Importing those pieces from any one of the page files would
 * put a cycle between them, which `lint:circular` refuses and which reads as an
 * accident to the next person; a header duplicated per file would drift instead.
 *
 * Stated as a class and not a tally on purpose: the next card file is a section
 * added, not this sentence to renumber. It imports from here like the rest.
 */

import { Box, Typography, Stack } from '@mui/material';

/**
 * Which place a card is about: the one head every card opens with (`CardHead`,
 * #2703), offered here so every card file imports its pieces from one module.
 */
export { CardHead as ItemHeader, partOfLead, type KindOfCard } from './CardHead';

/**
 * One labelled row of a queue card: what is waiting, and what it is called.
 *
 * Here rather than in either file that draws one, because the rows of a single
 * card are drawn from two now — the object's own held fields in
 * `WaitingToPublish`, its unread contents in `ArrivedTable` — and they stack in
 * the same column. The 56px label gutter is what lines them up, so it is one
 * decision: kept in two copies it would drift the first time a longer label
 * needed room, and nothing would fail.
 */
export function GatedRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Stack direction="row" spacing={2} alignItems="flex-start">
      <Typography variant="caption" color="text.secondary" sx={{ minWidth: 56, pt: 0.25 }}>
        {label}
      </Typography>
      <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
    </Stack>
  );
}

/** What to tell the curator when their answer was refused. */
export function messageFor(item: { name: string }, error: unknown): string {
  return `${item.name}: ${error instanceof Error ? error.message : 'could not be saved'}`;
}

// `describe()` lived here and cut every value at 120 characters. It is gone rather than
// tightened: on Aksum it turned a decision between 200 characters of a curator's text and
// 511 from the source into two ellipses, and the screen's whole purpose is to show what
// the decision rests on. `FactTable` renders both values whole and marks the difference.
