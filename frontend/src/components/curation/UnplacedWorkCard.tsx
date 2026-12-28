/**
 * The card of a famous work no museum is known to show (#1751, ADR-0345): the
 * Khufu ship, which stands at the Grand Egyptian Museum and whose Wikidata item
 * names no place.
 *
 * It is about a work, so its head is the work's own: its picture with the
 * credit, its name and what it is. Under it, what was read, then the question
 * and its answers: "Where is Khufu ship shown? [At a museum or place] [Nowhere
 * a visitor can go] [It is not one object] [Not sure]". A pick only chooses;
 * the first opens a search over Wikidata by name, id or link, which says which
 * places the catalogue holds, and one button records it: "Save: shown at Grand
 * Egyptian Museum". A place the catalogue does not hold cannot be saved. "Not
 * sure" writes nothing and moves on.
 */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Autocomplete, Box, Card, CardContent, Link, Stack, TextField, Typography } from '@mui/material';

import { queryKeys } from '../../api/queryKeys';
import { answerUnplacedWork, searchWorkVenues, type UnplacedWorkCard as UnplacedWork, type WorkVenue } from '../../api/reviewQueue';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { PictureWithCredit } from '../shared/PictureWithCredit';
import { AnswerChoice, NotSure, saveLabel } from '../shared/ReasonPick';
import { ReadFold, type ReadRow } from './ReadFold';
import { SAID } from './selection/answerWords';

type Answer = 'shown_at' | 'nowhere' | 'not_one_object';

const ANSWERS: ReadonlyArray<{ value: Answer; label: string }> = [
  { value: 'shown_at', label: 'At a museum or place' },
  { value: 'nowhere', label: 'Nowhere a visitor can go' },
  { value: 'not_one_object', label: 'It is not one object' },
];

/** The shortest name the endpoint searches for. */
const MIN_QUERY = 2;
/** How long the field waits after the last keystroke before it asks. */
const SEARCH_DELAY_MS = 300;

/** "illuminated manuscript", "painting by Jackson Pollock". */
function whatItIs({ type, makers }: UnplacedWork): string {
  return makers.length > 0 ? `${type} by ${makers.join(', ')}` : type;
}

function readRows(work: UnplacedWork): ReadRow[] {
  const entry = (
    <Link href={wikidataItemUrl(work.item) ?? undefined} target="_blank" rel="noopener noreferrer">Wikidata ↗</Link>
  );
  return [
    { label: 'Where it is', cells: [work.statedAt.length > 0 ? work.statedAt.join('; ') : 'Not stated'], source: entry },
    { label: 'Articles about it', cells: [`${work.wikipedias} Wikipedias`], source: entry },
  ];
}

function noOptionsText(query: string, failed: boolean): string {
  if (query.length < MIN_QUERY) return 'Type a name';
  return failed ? 'Wikidata did not answer. Try again.' : 'Nothing found by that name';
}

/** The search for the place that shows the work; each place says whether the catalogue holds it. */
function VenueSearch({ value, onChange, disabled }: {
  value: WorkVenue | null; onChange: (venue: WorkVenue | null) => void; disabled: boolean;
}) {
  const [input, setInput] = useState('');
  const query = useDebouncedValue(input.trim(), SEARCH_DELAY_MS);
  const search = useQuery({
    queryKey: queryKeys.curation.workVenueSearch(query),
    queryFn: () => searchWorkVenues(query),
    enabled: query.length >= MIN_QUERY && query !== value?.label,
    staleTime: 300_000,
  });
  return (
    <Autocomplete<WorkVenue>
      options={query.length >= MIN_QUERY ? search.data ?? [] : []}
      value={value}
      onChange={(_event, venue) => onChange(venue)}
      inputValue={input}
      onInputChange={(_event, text) => setInput(text)}
      // The endpoint has already searched; the field filters nothing out itself.
      filterOptions={(venues) => venues}
      getOptionLabel={(venue) => venue.label}
      isOptionEqualToValue={(venue, other) => venue.item === other.item}
      loading={search.isFetching}
      noOptionsText={noOptionsText(query, search.isError)}
      disabled={disabled}
      size="small"
      fullWidth
      renderOption={(props, venue) => (
        <li {...props} key={venue.item}>
          <Box>
            <Typography variant="body2">{venue.label}</Typography>
            <Typography variant="caption" color="text.secondary">
              {[venue.description, venue.placeId === null ? 'not in the catalogue' : 'in the catalogue'].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        </li>
      )}
      renderInput={(params) => (
        <TextField {...params} label="Museum or place" helperText="Its name, or a link to its Wikidata page" />
      )}
    />
  );
}

/** What the button records, in its words; nothing until the answer is whole. */
function records(answer: Answer | '', venue: WorkVenue | null): string {
  if (answer === 'nowhere') return 'nowhere to see it';
  if (answer === 'not_one_object') return 'not one object';
  return answer === 'shown_at' && venue?.placeName ? `shown at ${venue.placeName}` : '';
}

/** What the chosen answer does, in one line above its button; nothing until a place is picked. */
function consequence(answer: Answer, venue: WorkVenue | null): string {
  if (answer !== 'shown_at') return 'It gets no place, and nobody is asked about it again.';
  if (!venue) return '';
  if (venue.placeId === null) return `${venue.label} is not in the catalogue, so the work cannot be added to it yet. "Not sure" leaves the question open.`;
  return "Visitors see it on that place's page.";
}

export function UnplacedWorkCard({ work, onDone, onSkip }: {
  work: UnplacedWork; onDone: (message?: string) => void; onSkip?: () => void;
}) {
  const [answer, setAnswer] = useState<Answer | ''>('');
  const [venue, setVenue] = useState<WorkVenue | null>(null);
  const answering = useReviewAnswer({ placeId: venue?.placeId ?? undefined, onDone });
  const ready = records(answer, venue);
  const said = answer === '' ? '' : consequence(answer, venue);
  const save = () => {
    if (answer === '' || !ready) return;
    answering.press({
      send: () => answerUnplacedWork(work.item, answer === 'shown_at' ? { answer, venue: venue!.item } : { answer }),
      said: SAID.saved,
    });
  };
  const question = `Where is ${work.name} shown?`;
  return (
    <Card variant="outlined">
      <CardContent>
        <Stack direction="row" flexWrap="wrap" useFlexGap columnGap={2} rowGap={1} sx={{ mb: 1.5 }}>
          {work.imageUrl && <PictureWithCredit url={work.imageUrl} credit={work.imageCredit} alt={work.name} />}
          <Box sx={{ flex: '1 1 12rem', minWidth: 0 }}>
            <Typography variant="h6" component="h2" sx={{ overflowWrap: 'anywhere' }}>{work.name}</Typography>
            <Typography variant="body2" color="text.secondary">{whatItIs(work)}</Typography>
          </Box>
        </Stack>
        <ReadFold folded={false} columns={['Read']} rows={readRows(work)} />
        <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mt: 2, mb: 1 }}>{question}</Typography>
        <AnswerChoice label={question} value={answer} onChange={setAnswer} disabled={answering.busy} answers={ANSWERS}>
          <NotSure onSkip={onSkip} busy={answering.busy} />
        </AnswerChoice>
        {answer === '' ? <AnswerRefusal reason={answering.refusal} /> : (
          <Stack spacing={1.75} sx={{ mt: 2, pt: 1.75, borderTop: 1, borderColor: 'divider' }}>
            {answer === 'shown_at' && <VenueSearch value={venue} onChange={setVenue} disabled={answering.busy} />}
            {said && <Typography variant="body2" color="text.secondary">{said}</Typography>}
            <AnswerRefusal reason={answering.refusal} />
            <Stack direction="row" justifyContent="flex-end">
              <AnswerButton variant="contained" busy={answering.busy} disabled={!ready} onClick={save}>{saveLabel(ready)}</AnswerButton>
            </Stack>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
