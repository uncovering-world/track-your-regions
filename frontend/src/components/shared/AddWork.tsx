/**
 * A curator adds a work to the place their dialog is open on (#3741): the
 * statues of Rahotep and Nofret, which the Egyptian Museum in Cairo shows and
 * no source places there.
 *
 * One search asks the catalogue and Wikidata. A work the catalogue holds is
 * added as it is. One Wikidata knows opens the form with its facts filled in,
 * and one nobody knows is typed in: a name is enough. It is a section of the
 * dialog and not a dialog of its own, and folded until it is asked for.
 */

import { useState, type ReactNode } from 'react';
import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addWork, fetchWorkItemFacts, searchWorksToAdd, type HeldWorkCandidate, type WorkItemCandidate, type WorkItemFacts,
} from '../../api/addWork';
import { queryKeys } from '../../api/queryKeys';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { creators } from '../../utils/creatorList';
import { AnswerButton, AnswerRefusal } from './AnswerButton';
import { SPOKEN_ONLY } from './CopyButton';
import { LoadingSpinner } from './LoadingSpinner';
import { useWorkFields, WorkFields, type EditedWork } from './WorkFields';

/** The shortest name the endpoint searches for. */
const MIN_QUERY = 2;
/** How long the field waits after the last keystroke before it asks. */
const SEARCH_DELAY_MS = 300;

/** The work being added: Wikidata's, or one typed in under the name searched for. */
type Chosen = { item: string; label: string } | { typed: string };
type AddBody = Parameters<typeof addWork>[1];

const NOTHING_KNOWN: Omit<EditedWork, 'name'> = {
  artists: [], attributedArtists: [], artistsCurated: false, made: null, imageUrl: null, imageCredit: null,
};

const editedOf = (facts: WorkItemFacts): EditedWork => ({
  name: facts.name, artists: facts.makers, attributedArtists: facts.attributedMakers, artistsCurated: false,
  made: facts.made, imageUrl: facts.imageUrl, imageCredit: facts.imageCredit,
});

export function AddWork({ placeId, placeName, regionId }: { placeId: number; placeName: string; regionId?: number | null }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  // Kept here, so that "Back" from the form returns to what was found.
  const [words, setWords] = useState('');
  // The step a press ends takes the pressed button with it, so the next one takes the focus.
  const [begun, setBegun] = useState(false);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const adding = useReviewAnswer({ placeId, scope: 'works' });
  // A refusal belongs to the step it was given on.
  const [refusedHere, setRefusedHere] = useState(false);
  const add = (name: string, body: AddBody) => adding.press({
    onRefused: () => setRefusedHere(true),
    send: () => addWork(placeId, body),
    onSaved: () => {
      invalidateExperiences(queryClient, { experienceId: placeId, regionId });
      void queryClient.invalidateQueries({ queryKey: queryKeys.experience.contentsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.experience.curationLog(placeId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.experience.workToAddAll(placeId) });
      setAdded(name);
      setChosen(null);
      setOpen(false);
    },
  });
  const start = () => { setAdded(null); setWords(''); setBegun(true); setOpen(true); };

  return (
    <Box sx={{ mt: 2 }}>
      <Typography variant="subtitle2" component="h3" sx={{ mb: 0.5 }}>Works</Typography>
      {added && (
        <Alert severity="success" sx={{ mb: 1 }}>
          <b>{added}</b> is on this place&apos;s page now. To take it off again, open Curation History below.
        </Alert>
      )}
      {!open && (
        <Button size="small" variant="outlined" autoFocus={begun} onClick={start}>{added ? 'Add another work' : 'Add a work'}</Button>
      )}
      {open && !chosen && (
        <WorkSearch
          placeId={placeId} words={words} onWords={setWords} busy={adding.busy} onChoose={(work) => { setRefusedHere(false); setChosen(work); }}
          onCancel={() => { setRefusedHere(false); setOpen(false); }}
          onAdd={(work) => add(work.name, { treasureId: work.treasureId })}
        />
      )}
      {open && chosen && (
        <ChosenWork
          placeId={placeId} placeName={placeName} chosen={chosen} busy={adding.busy} onAdd={add} onBack={() => { setRefusedHere(false); setChosen(null); }}
        />
      )}
      <AnswerRefusal reason={refusedHere ? adding.refusal : null} />
    </Box>
  );
}

/** One row found: what it is called, what tells it from another of the name, and what can be done with it. */
function FoundRow({ name, detail, children }: { name: string; detail: string; children: ReactNode }) {
  return (
    <Stack
      component="li" direction="row" spacing={1} alignItems="center"
      sx={{ px: 1.5, py: 1, borderBottom: 1, borderColor: 'divider', '&:last-child': { borderBottom: 0 } }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 500, overflowWrap: 'anywhere' }}>{name}</Typography>
        {detail && <Typography variant="caption" color="text.secondary" display="block">{detail}</Typography>}
      </Box>
      {children}
    </Stack>
  );
}

function FoundGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block', fontWeight: 600 }}>{title}</Typography>
      <Box component="ul" aria-label={title} sx={{ m: 0, p: 0, listStyle: 'none', border: 1, borderColor: 'divider', borderRadius: 1 }}>
        {children}
      </Box>
    </Box>
  );
}

/** "statue by Agasias · at the Louvre". */
function heldDetail(work: HeldWorkCandidate): string {
  const by = creators(work.makers, [], 'inside');
  const at = work.shownAt.length > 0 ? `at ${work.shownAt.join(', ')}` : 'at no place yet';
  return [by ? `${work.type} by ${by}` : work.type, at].join(' · ');
}

/** Why an entry a curator named by its link cannot be added. */
const NOT_WORK = {
  living: 'A person or an animal, not a work', namesakes: 'A list of namesakes, not a work', body: 'A museum, a company or a band, not a work',
};

/** What the search has to say in a line: read out as it changes, since the focus stays in the field. */
function searchSays(failed: boolean, held: number, items: WorkItemCandidate[] | null | undefined): string {
  if (failed) return 'The search did not answer. Try again, or type the work in.';
  if (items === null) return 'Wikidata did not answer. Try again, or type the work in.';
  if (items === undefined) return '';
  return held + items.length === 0 ? 'Nothing found by that name.' : `${held + items.length} found.`;
}

function WorkSearch({ placeId, words, onWords, busy, onAdd, onChoose, onCancel }: {
  placeId: number; words: string; onWords: (words: string) => void; busy: boolean; onAdd: (work: HeldWorkCandidate) => void; onChoose: (chosen: Chosen) => void; onCancel: () => void;
}) {
  const asked = useDebouncedValue(words.trim(), SEARCH_DELAY_MS);
  const ready = asked.length >= MIN_QUERY;
  const search = useQuery({
    queryKey: queryKeys.experience.workSearch(placeId, asked),
    queryFn: () => searchWorksToAdd(placeId, asked),
    enabled: ready,
  });
  const held = search.data?.held ?? [];
  const items: WorkItemCandidate[] = search.data?.items ?? [];
  const says = ready && !search.isFetching ? searchSays(search.isError, held.length, search.data?.items) : '';
  return (
    // Positioned, or the line for a screen reader is placed against the whole window and stretches it.
    <Stack spacing={1.5} sx={{ pt: 1, position: 'relative' }}>
      <TextField
        size="small" fullWidth autoFocus label="Work" helperText="Its name, or a link to its Wikidata page"
        value={words} onChange={(event) => onWords(event.target.value)}
      />
      {ready && search.isFetching && <LoadingSpinner size={20} padding="4px 0" />}
      {ready && search.data && !search.isFetching && (
        <>
          {held.length > 0 && (
            <FoundGroup title="In the catalogue">
              {held.map((work) => (
                <FoundRow key={work.treasureId} name={work.name} detail={heldDetail(work)}>
                  {work.here
                    ? <Typography variant="caption" color="text.secondary">Already here</Typography>
                    : (
                      <AnswerButton size="small" variant="outlined" busy={busy} aria-label={`Add here: ${work.name}`} onClick={() => onAdd(work)}>
                        Add here
                      </AnswerButton>
                    )}
                </FoundRow>
              ))}
            </FoundGroup>
          )}
          {items.length > 0 && (
            <FoundGroup title="On Wikidata">
              {items.map(({ item, label, description, notWork }) => (
                <FoundRow key={item} name={label} detail={description ?? item}>
                  {notWork
                    ? <Typography variant="caption" color="text.secondary">{NOT_WORK[notWork]}</Typography>
                    : (
                      <Button size="small" variant="outlined" disabled={busy} aria-label={`Choose: ${label}, ${description ?? item}`} onClick={() => onChoose({ item, label })}>
                        Choose
                      </Button>
                    )}
                </FoundRow>
              ))}
            </FoundGroup>
          )}
        </>
      )}
      <Typography role="status" variant="body2" color={search.isError ? 'error' : 'text.secondary'} sx={says === '' || (items.length + held.length > 0 && search.data?.items) ? SPOKEN_ONLY : undefined}>
        {says}
      </Typography>
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button disabled={busy || words.trim().length < MIN_QUERY} onClick={() => onChoose({ typed: words.trim() })}>Type it in</Button>
      </Stack>
    </Stack>
  );
}

/** The form of the chosen work, once what Wikidata says of it is read. */
function ChosenWork({ placeId, chosen, ...form }: {
  placeId: number; placeName: string; chosen: Chosen; busy: boolean; onAdd: (name: string, body: AddBody) => void; onBack: () => void;
}) {
  const item = 'item' in chosen ? chosen.item : null;
  const facts = useQuery({
    queryKey: queryKeys.experience.workItemFacts(placeId, item ?? ''),
    queryFn: () => fetchWorkItemFacts(placeId, item!),
    enabled: item !== null,
  });
  if ('typed' in chosen) return <WorkForm {...form} item={null} type={null} typedName={chosen.typed} work={{ name: '', ...NOTHING_KNOWN }} />;
  if (facts.data) return <WorkForm {...form} item={facts.data.item} type={facts.data.type} work={editedOf(facts.data)} />;
  return (
    <Stack spacing={1}>
      {facts.isError
        ? <Typography variant="body2" color="error">Wikidata did not answer about <b>{chosen.label}</b>.</Typography>
        : <LoadingSpinner size={20} padding="4px 0" />}
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button onClick={form.onBack}>Back</Button>
        {facts.isError && <Button autoFocus onClick={() => { void facts.refetch(); }}>Try again</Button>}
      </Stack>
    </Stack>
  );
}

function WorkForm({ item, type, work: read, typedName, placeName, busy, onAdd, onBack }: {
  item: string | null; type: string | null; work: EditedWork; typedName?: string;
  placeName: string; busy: boolean; onAdd: (name: string, body: AddBody) => void; onBack: () => void;
}) {
  // As it was when the form opened: beside a newer answer, a field nobody touched would count as the curator's.
  const [work] = useState(read);
  const form = useWorkFields(work, typedName);
  const name = form.correction.name ?? work.name;
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        {item === null
          ? 'Only the title is needed. No update changes what you type.'
          : `From Wikidata: ${type}. What you change stays yours. The rest follows Wikidata.`}
      </Typography>
      <WorkFields form={form} work={work} adding />
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button onClick={onBack} disabled={busy}>Back</Button>
        <AnswerButton
          variant="contained" busy={busy} disabled={form.refused || name === ''}
          onClick={() => onAdd(name, item === null ? form.correction : { item, ...form.correction })}
        >
          Add to {placeName}
        </AnswerButton>
      </Stack>
    </Stack>
  );
}
