/**
 * The series card (#2126): a place Wikidata describes as made of places far
 * apart, asked whether it is one place or a group of places. Until a curator
 * answers, visitors see it as one place with one pin.
 *
 * The review cards' one head names the place (`ItemHeader`). Under it, the
 * table of what was read, open: what Wikidata says it is, how many parts it
 * names, how far apart they lie, where its pin stands among them, and which
 * parts are catalogue places, each with its distance. Then the question and
 * its answers: "Is Catacombs of Rome one place, or a group of places? [A group
 * of places] [One place] [Not sure]". A pick only chooses. *A group of places*
 * opens the step that ticks its parts among the catalogue places, all ticked
 * at first. Missing candidates require an explicit tick before publication. The step says the pin goes; one button records it, "Save: a group of
 * 4". The Airlift Memorial, whose three memorials the catalogue holds none of,
 * is a group with no part yet, and the step says nothing is drawn until one is
 * added. *One place* keeps its pin, and the question is not asked again.
 * *The same place as …* opens a search with the places near it (`PartSearch`,
 * `same`): Medinet Habu and the Mortuary Temple of Ramesses III, 70 m apart,
 * which Wikidata says is a part of it. The step says which of the two folds
 * into which, the older entry staying, and that the merge is undone from its
 * history; "Save: the same place as Mortuary Temple of Ramesses III". "Not
 * sure" writes nothing and moves on.
 *
 * A place asked because Jev reads it as a group (#3308), with no signal of
 * Wikidata's, says so in one quiet line under the table, drawn through
 * `JevReading`: Senegambian stone circles, whose item names no part, reads
 * "Jev reads it as a group of separate places, each visited on its own".
 */

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Box, Button, Card, CardContent, Checkbox, Link, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';

import { queryKeys } from '../../api/queryKeys';
import { SeriesParts } from './SeriesParts';
import { getSeriesCandidates, answerSeriesQuestion, type SeriesCandidates, type SeriesQuestion, type SeriesQuestionMembersItem } from '../../api/curation';
import type { PartCandidate } from '../../api/parts';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { ApiError } from '../../api/fetchUtils';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { formatDayMonth } from '../../utils/dateFormat';
import { distanceLabel } from '../../utils/moveDescription';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { worldViewList } from '../../utils/worldViewList';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { DenseThumbnail } from '../shared/DenseThumbnail';
import { ChoiceButton, NotSure, saveLabel } from '../shared/ReasonPick';
import { JevReading } from './JevReading';
import { ProgressChoice } from './parts/GroupProgress';
import { PartSearch } from './parts/PartSearch';
import { placeLine } from './parts/partWords';
import { ReadFold, type ReadRow } from './ReadFold';
import { ItemHeader } from './queueCard';
import { readingWords } from './VisitReadingLine';
import { placeInSentence } from '@tyr/shared/commemorates';
import { SentenceWithPlaces } from '../shared/PlaceTitle';

type OnDone = (message?: string) => void;
type Picked = 'series' | 'not_series' | 'same_place';
/** The place *the same place as …* names, as the search offered it. */
type Same = Pick<PartCandidate['place'], 'id' | 'name'>;

const QUIET = { fontSize: 13, color: 'text.secondary' } as const;
const STEP_TEXT = { fontSize: 14 } as const;

/** A pin this close to a part stands on it. */
const ON_A_PART_M = 100;

/** The item's Wikidata page, as the table's source cell. */
function WikidataLink({ item }: { item: string | null }) {
  const href = wikidataItemUrl(item);
  if (!href) return null;
  return <Link href={href} target="_blank" rel="noopener noreferrer">Wikidata ↗</Link>;
}

/** A class as a sentence starts with it: "A sculpture series". */
function classWords(label: string | null, item: string): string {
  if (!label) return item;
  const article = /^[aeiou]/i.test(label) ? 'An' : 'A';
  return `${article} ${label}`;
}

function places(n: number): string {
  return `${n.toLocaleString()} ${n === 1 ? 'place' : 'places'}`;
}

/** Its parts in the table's words: named, each linked, where Wikidata names five or fewer. */
function PartsCell({ question }: { question: SeriesQuestion }) {
  if (question.parts === 0) return <Box component="span" sx={{ color: 'text.disabled' }}>None named</Box>;
  if (question.partsNamed.length === 0) return <>{places(question.parts)}</>;
  return (
    <>
      {places(question.parts)}:{' '}
      {question.partsNamed.map((part, i) => (
        <span key={part.item}>
          {i > 0 && ', '}
          <Link href={wikidataItemUrl(part.item) ?? undefined} target="_blank" rel="noopener noreferrer">{part.label ?? part.item}</Link>
        </span>
      ))}
    </>
  );
}

/** Where its pin stands among its parts, or null where no part has a coordinate. */
function pinWords(question: SeriesQuestion): string | null {
  if (question.nearestPartM === null) return null;
  if (question.nearestPartM < ON_A_PART_M) return 'On one of its parts';
  return `${distanceLabel(question.nearestPartM)} from the nearest part`;
}

/** The distance of a member from the pin, "4 km from its pin", or null where it has no point. */
function fromPin(member: SeriesQuestionMembersItem): string | null {
  return member.distanceM === null ? null : `${distanceLabel(member.distanceM)} from its pin`;
}

/** What was read, open: one row per fact, and one under "In the catalogue" per catalogue place among its parts. */
function ReadTable({ question }: { question: SeriesQuestion }) {
  const source = <WikidataLink item={question.item} />;
  const rows: ReadRow[] = [];
  if (question.groupClass) {
    rows.push({ label: 'What it is', cells: [classWords(question.groupClass.label, question.groupClass.item)], source });
  }
  rows.push({ label: 'Its parts', cells: [<PartsCell key="parts" question={question} />], source });
  if (question.partsSpreadM !== null) rows.push({ label: 'Farthest two apart', cells: [distanceLabel(question.partsSpreadM)], source });
  if (question.ownSpreadM !== null) {
    rows.push({ label: 'Its own coordinates', cells: [`${distanceLabel(question.ownSpreadM)} apart`], source });
  }
  const pin = pinWords(question);
  if (pin) rows.push({ label: 'Its pin', cells: [pin], source });
  const held = question.members.length;
  rows.push({
    label: 'In the catalogue',
    cells: [held > 0
      ? `${held.toLocaleString()} of its parts`
      : <Box key="none" component="span" sx={{ color: 'text.disabled' }}>None of its parts</Box>],
  });
  for (const member of question.hasCandidates ? [] : question.members) {
    rows.push({
      label: <Box component="span" sx={{ fontWeight: 500, pl: 1.75 }}>{member.place.name}</Box>,
      cells: [fromPin(member) ?? ''],
      source: <WikidataLink item={member.item} />,
    });
  }
  return (
    <ReadFold
      folded={false}
      columns={['Read']}
      rows={rows}
      footer={(
        <Typography sx={{ ...QUIET, mt: 0.75 }}>
          Read {formatDayMonth(question.readAt)}. Until you answer, visitors see it as one place with one pin.
        </Typography>
      )}
    />
  );
}

/** A catalogue place among its parts, ticked to be one: `PartRow`'s look. */
function MemberRow({ member, ticked, busy, onTick }: {
  member: SeriesQuestionMembersItem; ticked: boolean; busy: boolean; onTick: (ticked: boolean) => void;
}) {
  const { place } = member;
  const distance = fromPin(member);
  return (
    <Box
      component="label"
      sx={{
        display: 'flex', gap: 1.25, alignItems: 'flex-start', p: 1.25, borderBottom: 1, borderColor: 'divider',
        '&:last-of-type': { borderBottom: 0 }, cursor: member.inScope ? 'pointer' : 'default',
        bgcolor: (theme) => (ticked ? alpha(theme.palette.primary.main, 0.06) : undefined),
      }}
    >
      <Checkbox
        size="small" checked={ticked} disabled={busy || !member.inScope} onChange={(event) => onTick(event.target.checked)}
        sx={{ p: 0, mt: 0.25 }} slotProps={{ input: { 'aria-label': place.name } }}
      />
      <DenseThumbnail imageUrl={place.image_url} title={place.name} credit={place.image_credit} reserve />
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{place.name}</Typography>
        <Typography variant="caption" color="text.secondary" display="block">
          {placeLine(place)}
          {place.waiting && <Box component="span" sx={{ color: 'warning.main' }}> · waiting for a curator</Box>}
        </Typography>
        <Typography variant="caption" color="text.secondary" display="block">
          Wikidata says it is a part{distance && ` · ${distance}`}
        </Typography>
        {!member.inScope && (
          <Typography variant="caption" color="text.secondary" display="block">Outside the regions you curate</Typography>
        )}
      </Box>
    </Box>
  );
}

/** The step under *A group of places*: its parts ticked among the catalogue places, or none to tick. */
function GroupStep({ question, ticked, busy, onTick }: {
  question: SeriesQuestion; ticked: ReadonlySet<number>; busy: boolean; onTick: (id: number, on: boolean) => void;
}) {
  if (question.members.length === 0) {
    return (
      <>
        <Box sx={{ border: 1, borderStyle: 'dashed', borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
          <Typography sx={STEP_TEXT}>
            {question.parts === 0
              ? 'Wikidata names none of its parts.'
              : `None of its ${question.parts.toLocaleString()} parts is in the catalogue yet.`}
          </Typography>
          <Typography sx={{ ...STEP_TEXT, mt: 0.75 }}>
            It stays in lists, but nothing is drawn on the map until a part is added. Its pin goes.
          </Typography>
        </Box>
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>Add a part from its card once one is in the catalogue.</Typography>
      </>
    );
  }
  const waiting = question.members.some((member) => member.place.waiting);
  return (
    <>
      <Typography sx={STEP_TEXT}>
        Its pin goes. The places you tick are drawn instead, and a visit to any of them counts here. More parts can be
        added later from its card.
      </Typography>
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
        {question.members.map((member) => (
          <MemberRow key={member.place.id} member={member} ticked={member.inScope && ticked.has(member.place.id)} busy={busy}
            onTick={(on) => onTick(member.place.id, on)} />
        ))}
      </Box>
      {waiting && (
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>A place waiting for a curator is drawn once it is published.</Typography>
      )}
    </>
  );
}

/**
 * The step under *The same place as …*: the places near it, or any found by
 * name, and once one is chosen, which of the two stays. The lower id is the
 * older entry, and stays.
 */
function SamePlaceStep({ item, same, busy, onChoose }: {
  item: ReviewQueueItem; same: Same | null; busy: boolean; onChoose: (same: Same) => void;
}) {
  const stays = same && (same.id < item.id ? same.name : item.name);
  const folds = same && (same.id < item.id ? item.name : same.name);
  return (
    <>
      <PartSearch
        experienceId={item.id} selfName={item.name} role="same" pending={busy} prompt="Find the place by name"
        chooseLabel="Choose" chosenId={same?.id ?? null} onChoose={(candidate) => onChoose(candidate.place)}
      />
      {same && (
        <Typography sx={STEP_TEXT}>
          {folds} folds into {stays}, the older entry. One pin stays, with both places’ kinds and visits. You can undo
          it from its history.
        </Typography>
      )}
    </>
  );
}

/** What Save records, in the button's words: "a group of 4", "a group, no part yet", "one place". */
function savedWords(picked: Picked, parts: number, same: Same | null): string | null {
  if (picked === 'same_place') return same && `the same place as ${placeInSentence(same.name)}`;
  if (picked === 'not_series') return 'one place';
  return parts > 0 ? `a group of ${parts.toLocaleString()}` : 'a group, no part yet';
}

/** The answer in the quiet line's words, once the card steps aside. */
function saidWords(picked: Picked, parts: number, same: Same | null): string {
  if (picked === 'same_place') return `The same place as ${same ? placeInSentence(same.name) : 'another place'}`;
  if (picked === 'not_series') return 'Kept as one place';
  return parts > 0 ? `Made a group of ${places(parts)}` : 'Made a group, no part yet';
}

/** What the answer sends: a group with its parts, one place, or the place it is the same place as. */
function bodyOf(picked: Picked, members: number[], same: Same | null) {
  if (picked === 'series') return { answer: picked, members };
  if (picked === 'same_place') return { answer: picked, sameAs: same!.id };
  return { answer: picked };
}

/**
 * One card per place asked. "Not sure" calls `onSkip`, which opens the next
 * place; without `onSkip` the card offers none.
 */
type CardProps = { item: ReviewQueueItem; onDone: OnDone; onSkip?: () => void };

export function SeriesQuestionCard(props: CardProps) {
  return <SeriesReview key={`${props.item.id}-${props.item.series_question?.readAt}`} {...props} />;
}

function previewOf(
  question: SeriesQuestion, members: number[], added: ReadonlySet<string>,
  snapshot: SeriesCandidates | undefined,
) {
  const selected = new Set(members);
  const chosen = question.members.filter(m => selected.has(m.place.id));
  const waiting = chosen.some(m => m.place.waiting);
  const names = chosen.map(m => m.place.name);
  const omitted: string[] = [];
  for (const candidate of snapshot?.candidates ?? []) {
    if (added.has(candidate.item)) names.push(candidate.label ?? candidate.item);
    else if (candidate.memberId === null || !selected.has(candidate.memberId)) omitted.push(candidate.label ?? candidate.item);
  }
  return { waiting, names, omitted };
}

function SeriesReview({ item, onDone, onSkip }: CardProps) {
  const question = item.series_question;
  const [picked, setPicked] = useState<Picked | null>(null);
  const [same, setSame] = useState<Same | null>(null);
  // Every place the curator may make a part starts ticked.
  const [ticked, setTicked] = useState<ReadonlySet<number>>(
    () => new Set((question?.members ?? []).filter((member) => member.inScope).map((member) => member.place.id)),
  );
  const [certifiedSet, setCertifiedSet] = useState<string | null>(null);
  const [browse, setBrowse] = useState(false);
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const snapshot = useQuery({
    queryKey: queryKeys.curation.seriesCandidates(item.id, question?.readAt),
    enabled: !!question?.hasCandidates && (browse || picked === 'series'),
    queryFn: () => getSeriesCandidates(item.id),
    // The evidence stays fixed, but a reopened question needs fresh catalogue matches.
    staleTime: Infinity,
    gcTime: 0,
  });
  const answering = useReviewAnswer({ placeId: item.id, onDone });
  const queryClient = useQueryClient();
  if (!question) return null;
  const busy = answering.busy;
  // A member the caller's scope no longer reaches shows unticked and disabled, and is not sent.
  const eligible = new Set(snapshot.data?.candidates.map(c => c.memberId));
  const members = question.members
    .filter(({ inScope, place }) => inScope && ticked.has(place.id) && (!snapshot.data || eligible.has(place.id)))
    .map((member) => member.place.id);
  const parts = picked === 'series' ? members.length + added.size : 0;
  const { waiting, names, omitted } = previewOf(question, members, added, snapshot.data);
  // A queue reread may change scope or publication without changing the proposal timestamp.
  const selection = JSON.stringify([members, [...added], snapshot.data?.version]);
  const certify = !waiting && certifiedSet === selection;
  if (certifiedSet !== null && !certify) setCertifiedSet(null);
  const loading = picked === 'series' && question.hasCandidates && !snapshot.data;
  const candidates = snapshot.isError
    ? <Button onClick={() => void snapshot.refetch()}>Could not load parts. Retry</Button>
    : <Typography variant="body2">Loading parts…</Typography>;
  const ask = `Is ${placeInSentence(item.name)} one place, or a group of places?`;
  const tick = (id: number, on: boolean) => setTicked((before) => {
    const after = new Set(before);
    if (on) after.add(id); else after.delete(id);
    return after;
  });
  const save = () => {
    if (!picked || loading || (picked === 'same_place' && !same)) return;
    answering.press({
      send: () => answerSeriesQuestion(item.id, {
        ...bodyOf(picked, members, same),
        ...(picked === 'series' && certify && parts >= 2 ? { certify: true } : {}),
        ...(picked === 'series' && added.size && snapshot.data
          ? { additions: { version: snapshot.data.version, items: [...added] } } : {}),
      }),
      onSaved: () => queryClient.removeQueries({
        queryKey: queryKeys.curation.seriesCandidates(item.id, question.readAt),
      }),
      said: saidWords(picked, parts, same),
      outcome: (data) => (data.placementFailed
        ? `${placeInSentence(item.name, 'start')} could not be re-placed into ${worldViewList(data.placementFailedWorldViews)}. Tell an admin.`
        : undefined),
      // Answered elsewhere, or its parts changed: the queue is read again.
      onRefused: (error) => {
        if (error instanceof ApiError && error.status === 409) {
          setCertifiedSet(null);
          setAdded(new Set());
          if (question.hasCandidates) void snapshot.refetch();
          invalidateExperiences(queryClient, { experienceId: item.id });
        }
      },
    });
  };
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={item} />
        <ReadTable question={question} />
        {question.readAsGroup !== null && (
          <Typography variant="body2" color="text.secondary" display="block" role="note" sx={{ mt: 1, fontSize: 13 }}>
            <JevReading confidence={question.readAsGroup}
              words={readingWords({ reading: 'group', confidence: question.readAsGroup })} />
          </Typography>
        )}
        {question.hasCandidates && picked !== 'series' && (
          <>
            <Button onClick={() => setBrowse(!browse)}>{browse ? 'Hide parts' : `View all ${question.parts} parts`}</Button>
            {browse && (snapshot.data ? <SeriesParts data={snapshot.data} question={question} /> : candidates)}
          </>
        )}
        <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mt: 2, mb: 1 }}><SentenceWithPlaces sentence={ask} names={[item.name]} /></Typography>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap role="group" aria-label={ask}>
          <ChoiceButton on={picked === 'series'} disabled={busy} onClick={() => setPicked('series')}>A group of places</ChoiceButton>
          <ChoiceButton on={picked === 'not_series'} disabled={busy} onClick={() => setPicked('not_series')}>One place</ChoiceButton>
          <ChoiceButton on={picked === 'same_place'} disabled={busy} onClick={() => setPicked('same_place')}>
            The same place as …
          </ChoiceButton>
          <NotSure onSkip={onSkip} busy={busy} />
        </Stack>
        {!picked && answering.refusal && <Box sx={{ mt: 2 }}><AnswerRefusal reason={answering.refusal} /></Box>}
        {picked && (
          <Stack spacing={1.5} sx={{ mt: 2, pt: 1.75, borderTop: 1, borderColor: 'divider' }}>
            {picked === 'series' && (
              <>
                <Typography component="h4" sx={{ fontSize: 16, fontWeight: 500 }}>Which places are its parts?</Typography>
                {!question.hasCandidates && <GroupStep question={question} ticked={ticked} busy={busy} onTick={(id, on) => { setCertifiedSet(null); tick(id, on); }} />}
                {question.hasCandidates && !snapshot.data && candidates}
                {question.hasCandidates && snapshot.data && (
                    <>
                      <Typography variant="body2">
                        The group loses its pin. New places are published immediately as parts of this group.
                        An unchecked place can still be added later.
                      </Typography>
                      <SeriesParts data={snapshot.data} question={question} selection={{
                        linked: ticked, added, busy,
                        change: (key, on) => {
                          setCertifiedSet(null);
                          if (typeof key === 'number') tick(key, on);
                          else setAdded(before => {
                            const next = new Set(before);
                            if (on) next.add(key); else next.delete(key);
                            return next;
                          });
                        },
                      }} />
                      <Typography variant="body2" fontWeight={600} aria-live="polite">
                        Link {members.length} existing · Publish {added.size} new
                      </Typography>
                      {!parts && <Typography variant="body2">Nothing will appear on the map until a part is added.</Typography>}
                    </>
                  )}
              </>
            )}
            {parts >= 2 && !loading && (waiting ? (
              <Typography variant="body2">Confirm the complete list in Parts once all selected places are published.</Typography>
            ) : (
              <ProgressChoice omitted={omitted} names={names} proposed={question.parts} checked={certify}
                onChange={on => setCertifiedSet(on ? selection : null)} busy={busy} />
            ))}
            {picked === 'not_series' && (
              <Typography sx={STEP_TEXT}>It keeps its one pin, and this question is not asked again.</Typography>
            )}
            {picked === 'same_place' && (
              <>
                <Typography component="h4" sx={{ fontSize: 16, fontWeight: 500 }}>The same place as which?</Typography>
                <SamePlaceStep item={item} same={same} busy={busy} onChoose={setSame} />
              </>
            )}
            <AnswerRefusal reason={answering.refusal} />
            <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
              <AnswerButton variant="contained" busy={busy} disabled={loading || (picked === 'same_place' && !same)} onClick={save}>
                {saveLabel(savedWords(picked, parts, same))}
              </AnswerButton>
            </Box>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
