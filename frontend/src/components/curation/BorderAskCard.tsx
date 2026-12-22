/**
 * The border card (#2999): a point place within reach of another region of
 * the base layer, asked which side of the line it is on. Readers find it where
 * its point lies meanwhile, which the line under the table says; no answer
 * stores a region (ADR-0252).
 *
 * The review cards' one head names the place (`ItemHeader`). Under it, the
 * table of what was read, open: its point, the region it is in, the nearest
 * other region and how far their border is. Then the question and its
 * answers: "Is Darresham Chapel in Nakhchivan, or in West Azarbaijan? [In
 * Nakhchivan, where its point is] [In West Azarbaijan: the border is drawn
 * off] [The point is off] [Not sure]". A pick only chooses, and one button
 * records it, saying what. *The border is drawn off* reports the line and
 * leaves the place where its point lies until the border is redrawn. *The
 * point is off* opens the map on the building, and the place follows its new
 * point. "Not sure" writes nothing and moves on.
 */

import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, Stack, Typography } from '@mui/material';

import { answerBorderAsk, type BorderAnswerBody, type BorderAsk } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { ApiError } from '../../api/fetchUtils';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { formatCoordinates } from '../../utils/coordinateParser';
import { describeMove, distanceLabel, moveLabel } from '../../utils/moveDescription';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { worldViewList } from '../../utils/worldViewList';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { LocationPicker } from '../shared/LocationPicker';
import { AnswerChoice, NotSure, saveLabel } from '../shared/ReasonPick';
import { ReadFold, type ReadRow } from './ReadFold';
import { ItemHeader } from './queueCard';
import { SAID } from './selection/answerWords';
import { placeInSentence } from '@tyr/shared/commemorates';
import { SentenceWithPlaces } from '../shared/PlaceTitle';

type OnDone = (message?: string) => void;
/** The answer picked: where its point is, the point off, or the line drawn off on the side of one near region. */
type Picked = 'stands' | 'moved' | `line:${number}`;

/** A region the card names: the one the point lies in, or one near it. */
type Leaf = NonNullable<BorderAsk['leaf']>;

const QUIET = { fontSize: 13, color: 'text.secondary' } as const;
/** A building fills the frame at this zoom, as in the place's own correction. */
const PLACE_ZOOM = 15;

/** "Nakhchivan, Azerbaijan": a region with its country, where the point of view names one. */
function leafWords(leaf: Leaf): string {
  return leaf.country && leaf.country !== leaf.name ? `${leaf.name}, ${leaf.country}` : leaf.name;
}

/** The point as the table says it, with why it is approximate where it is. */
function pointWords(ask: BorderAsk): string {
  const at = formatCoordinates(ask.latitude, ask.longitude);
  if (ask.approximate === 'shared') {
    return ask.sharedWith.length > 0 ? `${at}, also given for ${ask.sharedWith.join(', ')}` : `${at}, given for several places`;
  }
  if (ask.approximate === 'whole-minute') return `${at}, given to the whole minute`;
  return at;
}

/** Who gave the point, in the source cell: a source's name, or a curator who set it. */
function pointSourceWords(ask: BorderAsk): string {
  return ask.pointSource?.name ?? 'A curator';
}

/**
 * The run that would move the point back, in the caption under a moved one:
 * the World Heritage list for both of its sources, any other source by name.
 */
export function nextRunWords(source: BorderAsk['pointSource']): string | null {
  if (!source) return null;
  return /world heritage/i.test(source.name) ? 'the next World Heritage list run' : `the next ${source.name} run`;
}

/** The table of what was read, open, and the line under it: where readers find the place meanwhile. */
function ReadTable({ ask, leaf }: { ask: BorderAsk; leaf: Leaf }) {
  const [nearest, ...others] = ask.near;
  const rows: ReadRow[] = [
    { label: 'Its point', cells: [pointWords(ask)], source: pointSourceWords(ask) },
    { label: 'The region it is in', cells: [leafWords(leaf)], source: leaf.layer },
  ];
  if (nearest) {
    rows.push(
      { label: 'The nearest other region', cells: [leafWords(nearest)], source: nearest.layer },
      { label: 'Their border', cells: [`${distanceLabel(nearest.metres)} from the point`], source: nearest.layer },
    );
  }
  for (const other of others) {
    rows.push({ label: 'Another region near it', cells: [`${leafWords(other)}, ${distanceLabel(other.metres)} from the point`], source: other.layer });
  }
  return (
    <ReadFold
      folded={false}
      columns={['Read']}
      rows={rows}
      footer={(
        <Typography component="p" sx={{ ...QUIET, mt: 0.75 }}>
          Readers find it in {leaf.name}, where its point lies, until a border or the point moves.
        </Typography>
      )}
    />
  );
}

/** What one answer needs, under a line, ending in the one button that records it. */
function Step({ children, label, ready, busy, refusal, onSave }: {
  children: ReactNode; label: string; ready: boolean; busy: boolean; refusal: string | null; onSave: () => void;
}) {
  return (
    <Stack spacing={1.5} sx={{ mt: 2, pt: 1.75, borderTop: 1, borderColor: 'divider' }}>
      {children}
      <AnswerRefusal reason={refusal} />
      <Stack direction="row" justifyContent="flex-end">
        <AnswerButton variant="contained" busy={busy} disabled={!ready} onClick={onSave}>{label}</AnswerButton>
      </Stack>
    </Stack>
  );
}

/** The new point, on the map that opens on the building, with how far it moved and what saving it keeps. */
function MoveStep({ item, ask, to, onMove }: {
  item: ReviewQueueItem; ask: BorderAsk; to: { lat: number; lng: number } | null; onMove: (to: { lat: number; lng: number } | null) => void;
}) {
  const from = { lon: ask.longitude, lat: ask.latitude };
  // Said once the pin has moved: the map opens on the point itself.
  const moved = to !== null && (to.lat !== ask.latitude || to.lng !== ask.longitude);
  const sentence = moved ? describeMove(from, { lon: to.lng, lat: to.lat }) : null;
  const run = nextRunWords(ask.pointSource);
  return (
    <>
      <LocationPicker value={to} onChange={onMove} name={item.name} initialZoom={PLACE_ZOOM}
        origin={{ lat: ask.latitude, lng: ask.longitude }} />
      {sentence && <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{sentence}</Typography>}
      <Typography sx={QUIET}>
        {run ? `Saving keeps this point: ${run} will not move it back. ` : 'Saving keeps this point. '}
        Readers find it where the new point lies.
      </Typography>
    </>
  );
}

/** The body the answer sends, what its button says it records, and the quiet line it leaves. */
function answerOf(picked: Picked, ask: BorderAsk, leaf: Leaf, to: { lat: number; lng: number } | null):
  { body: BorderAnswerBody; records: string; said: string } | null {
  if (picked === 'stands') return { body: { answer: 'stands', regionId: leaf.regionId }, records: `in ${leaf.name}`, said: `Kept in ${leaf.name}` };
  if (picked === 'moved') {
    if (!to || (to.lat === ask.latitude && to.lng === ask.longitude)) return null;
    const by = moveLabel({ lon: ask.longitude, lat: ask.latitude }, { lon: to.lng, lat: to.lat });
    return {
      body: { answer: 'moved', regionId: leaf.regionId, latitude: to.lat, longitude: to.lng },
      records: by ? `the point, ${by}` : 'the point',
      said: SAID.movedPoint,
    };
  }
  const side = ask.near.find((near) => `line:${near.regionId}` === picked);
  if (!side) return null;
  return {
    body: { answer: 'line', regionId: leaf.regionId, sideRegionId: side.regionId },
    records: `the border is drawn off, it is in ${side.name}`,
    said: 'Border reported',
  };
}

/**
 * One card per place asked. "Not sure" calls `onSkip`, which opens the next
 * place; without `onSkip` the card offers none.
 */
export function BorderAskCard({ item, onDone, onSkip }: { item: ReviewQueueItem; onDone: OnDone; onSkip?: () => void }) {
  const ask = item.border_ask;
  const [picked, setPicked] = useState<Picked | ''>('');
  const [to, setTo] = useState<{ lat: number; lng: number } | null>(
    ask ? { lat: ask.latitude, lng: ask.longitude } : null,
  );
  const answering = useReviewAnswer({ placeId: item.id, onDone });
  const queryClient = useQueryClient();
  const leaf = ask?.leaf;
  if (!ask || !leaf) return null;
  const busy = answering.busy;
  const others = ask.near.map((near) => `in ${near.name}`).join(', or ');
  const question = `Is ${placeInSentence(item.name)} in ${leaf.name}, or ${others}?`;
  const answer = picked ? answerOf(picked, ask, leaf, to) : null;
  const save = () => {
    if (!answer) return;
    answering.press({
      send: () => answerBorderAsk(item.id, answer.body),
      said: answer.said,
      outcome: (data) => (data.placementFailed
        ? `${placeInSentence(item.name, 'start')} could not be re-placed into ${worldViewList(data.placementFailedWorldViews)}. Tell an admin.`
        : undefined),
      // Answered elsewhere, or its point or the border moved: the queue is read again.
      onRefused: (error) => {
        if (error instanceof ApiError && error.status === 409) invalidateExperiences(queryClient, { experienceId: item.id });
      },
      onSaved: () => {
        if (picked === 'moved') invalidateExperiences(queryClient, { experienceId: item.id });
      },
    });
  };
  const answers = [
    { value: 'stands' as Picked, label: `In ${leaf.name}, where its point is` },
    ...ask.near.map((near) => ({ value: `line:${near.regionId}` as Picked, label: `In ${near.name}: the border is drawn off` })),
    { value: 'moved' as Picked, label: 'The point is off' },
  ];
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={item} />
        <ReadTable ask={ask} leaf={leaf} />
        <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mt: 2, mb: 1 }}><SentenceWithPlaces sentence={question} names={[item.name]} /></Typography>
        <AnswerChoice label={question} value={picked} onChange={setPicked} disabled={busy} answers={answers}>
          <NotSure onSkip={onSkip} busy={busy} />
        </AnswerChoice>
        {!picked && <AnswerRefusal reason={answering.refusal} />}
        {picked && (
          <Step label={saveLabel(answer?.records)} ready={!!answer} busy={busy} refusal={answering.refusal} onSave={save}>
            {picked === 'stands' && (
              <Typography sx={{ fontSize: 14 }}>It is asked again only if its point or this border moves.</Typography>
            )}
            {picked.startsWith('line:') && (
              <Typography sx={{ fontSize: 14 }}>
                It stays in {leaf.name} until the border there is redrawn. Your report goes on the list of borders to fix.
              </Typography>
            )}
            {picked === 'moved' && <MoveStep item={item} ask={ask} to={to} onMove={setTo} />}
          </Step>
        )}
      </CardContent>
    </Card>
  );
}
