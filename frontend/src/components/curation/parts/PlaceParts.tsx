/**
 * The curator's *Parts* and *Part of* sections (#2118), in the curation dialog:
 * the place's card shows a curator what it shows a reader (#2618).
 *
 * *Parts*, on a place made of parts, lists its parts, each with whose word
 * makes it one, and adds a part at once, with Undo; *Part of*, on a part,
 * lists the wholes it counts toward and adds it to another. Taking one out
 * asks first (`PartRow`). The search for a part opens on a press, so its list
 * of near places never stands between a curator and the rest of the dialog; an
 * empty World Heritage site then finds the places near it (the Brâncuși
 * ensemble and its three works). A group of places a
 * curator made, shown by its parts, is offered the catalogue places Wikidata
 * names as its parts, each with *Add*, above the search (#2126, mock M3): the
 * Catacombs of Rome its four catacombs, "Wikidata names 3 more in the
 * catalogue" once one is added. Its first part asks nothing more, since the
 * curator chose the group. The first part of a
 * place in a kind of its own that has no shape of its own makes it a place
 * shown only by its parts, a serial object never merged and found by no item
 * (ADR-0218 decision 13), so the section says so before the search, and the add
 * says it knew (`makesWhole`); a point, an area or a line keeps its item, and
 * the section says nothing (`in_kind` says which). Every word is a record of the Curators source that
 * no run undoes (`partRecordController.ts`). A part that holds a list line can
 * hand it to the place it names in one act, *Replace with…* (#2527,
 * `partLineController.ts`), and the Undo moves it back.
 */

import { useState } from 'react';
import { Alert, Box, Button, IconButton, Snackbar, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../api/fetchUtils';
import {
  addPart, fetchPlaceParts, replacePartLine, takeOutPart,
  type PartCandidate, type PartLineMoved, type PartRow as Row, type PartWordAnswered,
} from '../../../api/parts';
import { queryKeys } from '../../../api/queryKeys';
import { refusalLine, useReviewAnswer } from '../../../hooks/useReviewAnswer';
import { plural } from '../../../utils/plural';
import { AnswerButton, AnswerRefusal } from '../../shared/AnswerButton';
import { EditProgress } from './GroupProgress';
import { PartRow } from './PartRow';
import { Candidate, PartSearch } from './PartSearch';
import { placeInSentence } from '@tyr/shared/commemorates';
import { NamedPlace } from '../../shared/PlaceTitle';

/**
 * One word on a pair: the whole, the place, and what the curator was told; for
 * a moved list line, the place it moves to as well.
 */
interface Word {
  wholeId: number;
  partId: number;
  partName: string;
  note?: string;
  makesWhole?: boolean;
  withId?: number;
  withName?: string;
  /** The list line a replace moves, by its reference ("456-002"). */
  reference?: string;
  /** The move an Undo reverses: its history row on the whole. */
  undoes?: number;
}

type Act = 'add' | 'take-out' | 'replace';

/** How many standing parts the section shows before *Show N more parts*: Wudang's site has 45. */
const FIRST_PARTS = 5;

/** What the snackbar says, and the act its Undo takes. */
interface Said { message: string; undo?: Word & { act: Act } }

function useParts(experienceId: number) {
  return useQuery({
    queryKey: queryKeys.curation.placeParts(experienceId),
    queryFn: () => fetchPlaceParts(experienceId),
    // Read afresh on every opening: a run or another curator may have moved a part.
    staleTime: 0,
  });
}

/** The heading and lines over a section's box. */
function SectionHead({ title, caption, more }: { title: string; caption: string; more?: string }) {
  return (
    <>
      <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>{title}</Typography>
      <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: more ? 0 : 1 }}>{caption}</Typography>
      {more && <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>{more}</Typography>}
    </>
  );
}

/** What the *Parts* section says over its box: its parts, or what a place with none shows. */
function partsCaption(standing: number, series: boolean, offered: number): { caption: string; more?: string } {
  if (standing > 0) return { caption: 'The places a traveller visits for it. A visit to any of them counts here.' };
  if (!series) return { caption: 'No parts yet. Visitors see it as one place with one pin.' };
  const more = 'Nothing is drawn on the map until one is added.';
  if (offered === 0) return { caption: 'No part yet.', more };
  const these = offered === 1 ? 'this place' : `these ${offered.toLocaleString()} places`;
  return { caption: `No part yet. Wikidata names ${these} in the catalogue as its parts.`, more };
}

/** The warning a place in a kind of its own carries before its first part. */
function FirstPartNote({ name }: { name: string }) {
  return (
    <Alert severity="warning" sx={{ py: 0, mb: 1 }}>
      Its first part makes <NamedPlace name={name} /> a place shown only by its parts. Visitors then tick its parts, and it is never merged
      with another place. A run of another kind that lists its Wikidata item brings that place again for review.
    </Alert>
  );
}

export function PlaceParts({ experienceId, regionId, isSite }: {
  experienceId: number;
  /** The region whose list the dialog was opened from, re-read with an answer: a first part can take the place's pin off it. */
  regionId: number | null;
  /** The place stands in World Heritage Sites: its *Parts* section is drawn with no part in it yet. */
  isSite: boolean;
}) {
  const queryClient = useQueryClient();
  const parts = useParts(experienceId);
  const [said, setSaid] = useState<Said | null>(null);
  const [opened, setOpened] = useState<'whole' | 'part' | null>(null);
  // The word the server asked to confirm, and its sentence, kept while it is sent again.
  const [needsWhole, setNeedsWhole] = useState<{ word: Word; why: string } | null>(null);
  const [allParts, setAllParts] = useState(false);

  // A word moves two cards: this place's and the other end's, whose "Part of"
  // line or list of places changes with it. This place's own caches and the
  // queue are the answer's re-read (`useReviewAnswer`); the rest is read here.
  const settled = ({ wholeId, partId, withId }: Word) => {
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.placePartsAll });
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.partCandidatesAll });
    queryClient.invalidateQueries({ queryKey: queryKeys.experience.curationLogAll });
    const others = [wholeId === experienceId ? partId : wholeId, ...(withId === undefined ? [] : [withId])];
    for (const other of others) {
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.one(other) });
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.locations(other) });
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.contents(other) });
    }
    // A whole's count is over its leaves, and a word adds or removes a part from both places.
    queryClient.invalidateQueries({ queryKey: queryKeys.visited.experiencesAll });
  };
  // The curate dialog's answer: it steps nothing aside and shows its own result,
  // so its button works only until the server answers. Its own scope, since the
  // dialog may be opened from a card on the review page's bench.
  const word = useReviewAnswer({ placeId: experienceId, regionId, scope: 'parts', waitsForQueue: false });
  const send = ({ act, ...w }: Word & { act: Act }) => word.press({
    send: (): Promise<PartWordAnswered | PartLineMoved> => {
      if (act === 'replace') {
        return replacePartLine(w.wholeId, {
          partId: w.partId, withId: w.withId!, reference: w.reference!, undoes: w.undoes, note: w.note || undefined,
        });
      }
      return act === 'add'
        ? addPart(w.wholeId, { partId: w.partId, note: w.note || undefined, makesWhole: w.makesWhole })
        : takeOutPart(w.wholeId, { partId: w.partId, note: w.note || undefined });
    },
    onSaved: answer => {
      settled(w);
      setNeedsWhole(null);
      if (act === 'replace') {
        // Undone, the line moves back, naming this move: both places' words come back as they were.
        const moved = answer as PartLineMoved;
        setSaid({
          message: `The line ${moved.reference} moved from ${placeInSentence(w.partName)} to ${placeInSentence(w.withName!)}.`,
          undo: {
            wholeId: w.wholeId, partId: w.withId!, partName: w.withName!, withId: w.partId, withName: w.partName,
            reference: moved.reference, undoes: moved.logId, act: 'replace',
          },
        });
      } else if (act === 'take-out') {
        // Undone, the place had the part: its first part asks nothing again.
        setSaid({ message: `${placeInSentence(w.partName, 'start')} taken out.`, undo: { ...w, note: undefined, makesWhole: true, act: 'add' } });
      } else {
        const done = (answer as PartWordAnswered).act === 'put_back' ? 'put back' : 'added as a part';
        const message = `${placeInSentence(w.partName, 'start')} ${done}.`;
        setSaid({ message, undo: { ...w, note: undefined, act: 'take-out' } });
      }
    },
    onRefused: error => {
      // A whole found by name may stand in a kind of its own: say what its first part does, then ask
      // again. Any other refusal replaces that question, so its button is never left on a new one.
      setNeedsWhole(act === 'add' && error instanceof ApiError && error.code === 'makes-whole' ? { word: w, why: refusalLine(error) } : null);
    },
  });
  const data = parts.data;
  if (parts.isError && !data) {
    return (
      <Alert severity="error" sx={{ mt: 1 }} action={<Button color="inherit" size="small" onClick={() => parts.refetch()}>Try again</Button>}>
        The parts of this place could not be loaded.
      </Alert>
    );
  }
  if (!data) return null;
  const say = (w: Word, act: Act) => { setSaid(null); send({ ...w, act }); };
  const standing = data.parts.filter(row => row.standing);
  const shownParts = allParts ? standing : standing.slice(0, FIRST_PARTS);
  const hiddenParts = standing.length - shownParts.length;
  const isWhole = data.parts.length > 0;
  const makesWhole = standing.length === 0 && data.in_kind;
  // A group a curator made asks nothing of its first part: the curator chose it.
  const firstPartAsks = makesWhole && !data.series;
  const addPartOf = (c: PartCandidate) =>
    say({ wholeId: experienceId, partId: c.place.id, partName: c.place.name, makesWhole: makesWhole || undefined }, 'add');
  const offeredIds = new Set(data.offered.map(c => c.place.id));
  const addToWhole = (c: PartCandidate) => say({ wholeId: c.place.id, partId: experienceId, partName: data.name }, 'add');
  const rowsOf = (rows: Row[], side: 'parts' | 'wholes') => rows.map(row => {
    const pair = side === 'parts'
      ? { wholeId: experienceId, partId: row.place.id, partName: row.place.name }
      : { wholeId: row.place.id, partId: experienceId, partName: data.name };
    return (
      <PartRow
        key={`${side}-${row.place.id}`}
        row={row}
        side={side}
        wholeId={pair.wholeId}
        wholeName={side === 'parts' ? data.name : row.place.name}
        partId={pair.partId}
        partName={pair.partName}
        regionId={regionId}
        onDated={() => {
          settled(pair);
          setSaid({ message: `Dates of ${placeInSentence(pair.partName)} saved.` });
        }}
        pending={word.busy}
        onTakeOut={note => say({ ...pair, note }, 'take-out')}
        onPutBack={() => say(pair, 'add')}
        onReplace={side === 'parts' && row.list
          ? (to) => say({ ...pair, withId: to.place.id, withName: to.place.name, reference: row.list!.reference }, 'replace')
          : undefined}
      />
    );
  });
  const partsSearch = opened !== 'part' ? (
    <Box sx={{ p: 1.25 }}><Button size="small" onClick={() => setOpened('part')}>Add a part to it…</Button></Box>
  ) : (
    <Box sx={{ p: 1.25 }}>
      {data.merged_onto && standing.length === 0 ? (
        <Alert severity="info" sx={{ py: 0 }}>
          Another place was merged into <NamedPlace name={data.name} />. Its first part makes it a place shown only by its parts, which is
          never merged, so undo that merge from its history first.
        </Alert>
      ) : (
        <>
          {firstPartAsks && <FirstPartNote name={data.name} />}
          <PartSearch
            experienceId={experienceId} selfName={data.name} role="part" pending={word.busy} onChoose={addPartOf} leaveOut={offeredIds}
          />
        </>
      )}
    </Box>
  );

  return (
    <Box sx={{ mb: 2 }}>
      {(isWhole || isSite || data.series) && (
        <Box sx={{ mb: 2 }}>
          <SectionHead
            title={standing.length > 0 ? `Parts (${standing.length})` : 'Parts'}
            {...partsCaption(standing.length, data.series, data.offered.length)}
          />
          {data.certification && <EditProgress data={data}
            key={JSON.stringify([experienceId, data.certification, standing.map(row => row.place.id)])} />}
          <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
            {rowsOf(shownParts, 'parts')}
            {hiddenParts > 0 && (
              <Box sx={{ px: 1.25, py: 0.5, borderBottom: 1, borderColor: 'divider' }}>
                <Button size="small" onClick={() => setAllParts(true)}>Show {plural(hiddenParts, 'more part')}</Button>
              </Box>
            )}
            {rowsOf(data.parts.filter(row => !row.standing), 'parts')}
            {data.offered.length > 0 && (
              <Box sx={{ px: 1.25, '& > :first-of-type': { borderTop: 0 } }}>
                {standing.length > 0 && (
                  <Typography variant="overline" color="text.secondary" display="block" sx={{ pt: 1, lineHeight: 1.5 }}>
                    Wikidata names {data.offered.length.toLocaleString()} more in the catalogue
                  </Typography>
                )}
                {/* The caption or the heading says Wikidata names them: no row says it again. */}
                {data.offered.map(candidate => (
                  <Candidate
                    key={candidate.place.id} candidate={{ ...candidate, named_part: false }} role="part" selfName={data.name}
                    pending={word.busy} onChoose={addPartOf}
                  />
                ))}
              </Box>
            )}
            <Box sx={{ borderTop: data.parts.length > 0 || data.offered.length > 0 ? 1 : 0, borderColor: 'divider' }}>{partsSearch}</Box>
          </Box>
        </Box>
      )}
      <SectionHead title="Part of" caption="The wholes a visit here counts toward." />
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
        {rowsOf(data.wholes, 'wholes')}
        <Box sx={{ p: 1.25, borderTop: data.wholes.length > 0 ? 1 : 0, borderColor: 'divider' }}>
          {opened === 'whole'
            ? <PartSearch experienceId={experienceId} selfName={data.name} role="whole" pending={word.busy} onChoose={addToWhole} />
            : <Button size="small" onClick={() => setOpened('whole')}>Add it to a whole…</Button>}
        </Box>
        {!isWhole && !isSite && !data.series && (
          <Box sx={{ borderTop: 1, borderColor: 'divider' }}>{partsSearch}</Box>
        )}
      </Box>
      {needsWhole && (
        <Alert
          severity="warning"
          sx={{ py: 0, mt: 1 }}
          action={(
            <AnswerButton size="small" color="inherit" busy={word.busy} onClick={() => say({ ...needsWhole.word, makesWhole: true }, 'add')}>
              Add all the same
            </AnswerButton>
          )}
        >
          {needsWhole.why}
        </Alert>
      )}
      {!needsWhole && <AnswerRefusal reason={word.refusal} />}
      <Snackbar
        open={said !== null}
        autoHideDuration={8000}
        onClose={(_, reason) => { if (reason !== 'clickaway') setSaid(null); }}
        message={said?.message}
        action={(
          <>
            {said?.undo && (
              <AnswerButton size="small" color="inherit" busy={word.busy} onClick={() => said.undo && say(said.undo, said.undo.act)}>
                Undo
              </AnswerButton>
            )}
            <IconButton size="small" color="inherit" aria-label="Close" onClick={() => setSaid(null)}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </>
        )}
      />
    </Box>
  );
}
