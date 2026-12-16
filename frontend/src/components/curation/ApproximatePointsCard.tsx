/**
 * Where is this component? (#1853) The World Heritage list placed some
 * components of a serial site only roughly: to the whole minute, a cell of
 * about 1.8 × 1.5 km (the Longmen Grottoes stand 10 km from the list's point),
 * or on a point another component shares (Echmiatsin's cathedral, church and
 * cemetery on one street corner). One card per site, a row per such point.
 *
 * Each row says why the point is rough and lists what says where the component
 * really stands, nearest first within each source: an OpenStreetMap object
 * carrying the component's own World Heritage reference, the component's
 * Wikidata item, an item the component-item finder proposes for it, an
 * OpenStreetMap object named like it. A curator picks a hint, places the
 * component by hand, or keeps the list's point, which is the answer for a
 * large area the point stands for well enough (the Okavango Delta). Each
 * answer is the curator's placement of the component's place (`correctPlace`):
 * a claim on its coordinate, which a later run keeps and which closes the
 * question. Readers see the list's point until then.
 */

import { useMemo, useState } from 'react';
import { Box, Button, Card, CardContent, Link, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { askPointNamesakes, correctPlace, suggestPointHints, type PointHintSuggestions } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { distanceLabel } from '../../utils/moveDescription';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { PointPreviewDialog } from '../shared/PointPreviewDialog';
import { ComponentItemsMap, type MapFocus } from './ComponentItemsMap';
import { minuteCell, minuteCellSize } from './minuteCell';
import { ItemHeader } from './queueCard';
import { JEV_SURE, JevReading, placeReadingWords } from './JevReading';
import { SAID } from './selection/answerWords';

type OnDone = (message?: string) => void;
export type ApproximatePoint = NonNullable<ReviewQueueItem['approximate_points']>[number];
type Hint = ApproximatePoint['hints'][number];
type HintJudgement = PointHintSuggestions['suggestions'][number];

/** The key a hint's judgement is found by: its component's record, its source and its own id. */
const hintKey = (recordId: number, hint: Pick<Hint, 'source' | 'ref'>) => `${recordId}:${hint.source}:${hint.ref}`;

/**
 * A point's hints in the card's order, with a hint Jev is very sure is another
 * place (`JEV_SURE`) moved after the rest (#1913): kept in the list, since a
 * judgement is a suggestion and never chosen for the curator.
 */
export function hintsInOrder(point: ApproximatePoint, judgementOf: (key: string) => HintJudgement | undefined): Hint[] {
  const surelyElsewhere = (hint: Hint) => {
    const judged = judgementOf(hintKey(point.recordId, hint));
    return judged?.judgement === 'other' && judged.confidence >= JEV_SURE;
  };
  return [...point.hints.filter(hint => !surelyElsewhere(hint)), ...point.hints.filter(surelyElsewhere)];
}

/** Why the list's point says only roughly where the component is. */
export function reasonWords(point: ApproximatePoint): string {
  if (point.reason === 'shared') {
    return 'The list puts it on the same point as another component of the site, so the point stands for neither.';
  }
  return `The list gives it to the whole minute: it may stand anywhere in a cell of about ${minuteCellSize(point.latitude)} around this point.`;
}

/** Where a hint comes from, in the curator's words. */
export function hintSource(hint: Hint): string {
  switch (hint.source) {
    case 'osm-ref': return 'OpenStreetMap, carrying its World Heritage reference';
    case 'party': return "its country's own table of the site's components";
    case 'item': return 'its own Wikidata item';
    case 'candidate': return 'an item proposed for it';
    case 'osm-name': return 'OpenStreetMap, named like it';
  }
}

/** Where a hint's own page is: its Wikidata item, its OpenStreetMap object, or its row's page in its country's table. */
export function hintHref(hint: Hint): string | null {
  if (hint.source === 'item' || hint.source === 'candidate') return wikidataItemUrl(hint.ref);
  if (hint.source === 'party') return safeHref(hint.ref);
  const kind = { N: 'node', W: 'way', R: 'relation' }[hint.ref[0]];
  return kind ? safeHref(`https://www.openstreetmap.org/${kind}/${hint.ref.slice(1)}`) : null;
}

/** The hint picked on `point`: none after *Place it by hand*, the first before any pick. */
function pickedHint(point: ApproximatePoint, picked: string | null | undefined): Hint | null {
  if (picked === null) return null;
  if (picked === undefined) return point.hints[0] ?? null;
  return point.hints.find(h => hintKey(point.recordId, h) === picked) ?? null;
}

export function ApproximatePointsCard({ item, onDone }: { item: ReviewQueueItem; onDone: OnDone }) {
  const listed = useMemo(() => item.approximate_points ?? [], [item.approximate_points]);
  const hintKeys = useMemo(
    () => listed.flatMap(each => each.hints.map(h => hintKey(each.recordId, h))), [listed],
  );
  // Jev's judgement of each hint, where this deployment asks Jev (#1913): shown
  // beside the hint, never chosen for the curator. Keyed by the hints: a
  // judgement is about the hints it was asked for, and a card showing new ones
  // asks again. A failed read shows none.
  const { data: judged } = useQuery({
    queryKey: queryKeys.experience.pointHintSuggestions(item.id, JSON.stringify(hintKeys)),
    queryFn: () => suggestPointHints(item.id),
    enabled: hintKeys.length > 0,
    staleTime: 300_000,
    retry: false,
  });
  const judgementOf = useMemo(() => {
    const byKey = new Map((judged?.suggestions ?? []).map(s => [hintKey(s.recordId, s), s]));
    return (key: string) => byKey.get(key);
  }, [judged]);
  const points = useMemo(
    () => listed.map(each => ({ ...each, hints: hintsInOrder(each, judgementOf) })), [listed, judgementOf],
  );
  // The hint picked is kept by its key, not its place in the list: Jev's
  // judgements can arrive after a pick and move a hint (`hintsInOrder`).
  // Undefined until a pick: the point's first hint.
  const [reading, setReading] = useState<{ point: number; hint?: string | null }>({ point: 0 });
  const [byHand, setByHand] = useState<ApproximatePoint | null>(null);
  const point = points[Math.min(reading.point, points.length - 1)];
  // After an answer the card stays on the points still open (the queue re-reads
  // it without the one answered), at the answered point's place in the list,
  // which is then the next open point, on its first hint. The place is the
  // answered point's own, not the one being read, which a click may have moved
  // while the answer was on its way.
  const answered = (target: ApproximatePoint) => {
    setReading({ point: Math.max(0, points.findIndex(x => x.recordId === target.recordId)) });
  };
  const hint = point ? pickedHint(point, reading.hint) : null;
  // Kept while the point and the hint stay the same: the map eases to its focus
  // whenever the focus changes, and a new one each render would undo a zoom.
  const focus = useMemo<MapFocus | null>(() => (point ? {
    point: { placeId: point.placeId, name: point.name ?? point.ref ?? 'This component', latitude: point.latitude, longitude: point.longitude },
    candidate: hint ? { label: hint.label ?? hint.ref, latitude: hint.latitude, longitude: hint.longitude, distance: distanceLabel(hint.metres) } : null,
  } : null), [point, hint]);
  const cell = useMemo(() => (point?.reason === 'whole-minute' ? minuteCell(point) : null), [point]);

  // Each point's answer is the card's. It settles the card only where it is the
  // last point the card asks about; otherwise the card stays, its buttons working
  // until the queue is read again without the point answered. A refusal leaves
  // the point and the hint picked as they were, its line on the point it was sent for.
  const answer = useReviewAnswer({ placeId: item.id, onDone });
  const [sentFor, setSentFor] = useState<number | null>(null);
  const place = (target: ApproximatePoint, at: { latitude: number; longitude: number }, word: string, said: string) => {
    setSentFor(target.recordId);
    answer.press({
      send: () => correctPlace(target.placeId, { latitude: at.latitude, longitude: at.longitude }),
      said: points.length === 1 ? said : undefined,
      outcome: () => `${item.name}: ${target.name ?? target.ref ?? 'a component'} ${word}`,
      onSaved: () => answered(target),
    });
  };

  // The full OpenStreetMap, asked for one point's namesakes (#2243): what the
  // layer does not keep. The answer becomes the point's hints, so only the
  // queue is read again; it answers no question of the card.
  const ask = useReviewAnswer({
    placeId: item.id,
    scope: 'namesakes',
    reread: queryClient => queryClient.invalidateQueries({ queryKey: queryKeys.curation.reviewQueueAll }),
  });
  const [askedFor, setAskedFor] = useState<number | null>(null);
  const askNamesakes = (target: ApproximatePoint) => {
    setAskedFor(target.recordId);
    ask.press({ send: () => askPointNamesakes(item.id, target.recordId) });
  };

  if (!point || !focus) return null;

  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={item} />
        <Typography variant="body2" sx={{ mb: 2 }}>
          The World Heritage list places {points.length === 1 ? 'one component' : `${points.length} components`} of this
          site only roughly. Say where each stands, in any order — pick a component to show it on the map — then pick
          a hint, place it by hand, or keep the list&apos;s point where it
          stands for a large area well enough. Readers see the list&apos;s point until you answer.
        </Typography>
        <ComponentItemsMap
          sitePoints={item.site_points ?? []}
          focus={focus}
          cell={cell}
          noCandidate="No hint picked"
        />
        <Stack spacing={2} sx={{ mt: 2 }}>
          {points.map((each, p) => (
            // A click on the row picks the point to read, in any order: the map
            // follows it, its hints and all (*Show it on the map* below is the
            // same for a keyboard). Its buttons pick a hint of the same point, and
            // their click reaches the row after their own pick, in the same batch:
            // the update reads the pick already made, so the row keeps the hint
            // chosen rather than clearing it.
            <Box
              key={each.recordId}
              onClick={() => setReading(r => (r.point === p ? r : { point: p }))}
              sx={{
                border: 1, borderColor: p === reading.point ? 'primary.main' : 'divider', borderRadius: 1, p: 1.5,
                cursor: p === reading.point ? 'default' : 'pointer',
                '&:hover': p === reading.point ? undefined : { borderColor: 'text.secondary' },
              }}
            >
              <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                {each.name ?? 'Unnamed component'}{each.ref ? ` (${each.ref})` : ''}
              </Typography>
              <Typography variant="body2" color="text.secondary">{reasonWords(each)}</Typography>
              {/* A refusal stepped back on the card comes with no point named: it is the one read. */}
              {each.recordId === (sentFor ?? point.recordId) && <AnswerRefusal reason={answer.refusal} />}
              {each.hints.length === 0 && (
                <Typography variant="body2" sx={{ mt: 1 }}>Nothing says where else it stands: place it by hand, or keep it.</Typography>
              )}
              <Stack spacing={0.5} sx={{ mt: 1 }}>
                {each.hints.map((h) => {
                  const href = hintHref(h);
                  const judgement = judgementOf(hintKey(each.recordId, h));
                  return (
                    <Stack key={`${h.source}:${h.ref}`} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                      <Typography variant="body2" sx={{ minWidth: 0 }}>
                        <strong>{h.label ?? h.ref}</strong> — {hintSource(h)},{' '}
                        {href ? <Link href={href} target="_blank" rel="noopener noreferrer">{h.ref}</Link> : h.ref},{' '}
                        {distanceLabel(h.metres)} from the list&apos;s point
                        {judgement && (
                          <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                            <JevReading confidence={judgement.confidence} words={placeReadingWords(judgement)} />
                          </Typography>
                        )}
                      </Typography>
                      <Button size="small" onClick={() => setReading({ point: p, hint: hintKey(each.recordId, h) })}>Show on the map</Button>
                      <AnswerButton
                        size="small" variant="outlined" busy={answer.busy}
                        onClick={() => place(each, h, `moved ${distanceLabel(h.metres)} to ${h.label ?? h.ref}`, SAID.movedPoint)}
                      >
                        Move here
                      </AnswerButton>
                    </Stack>
                  );
                })}
              </Stack>
              <NamesakesLine point={each} asking={ask.busy && askedFor === each.recordId}
                failed={ask.refusal !== null && askedFor === each.recordId}
                onAsk={() => askNamesakes(each)} />
              <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
                {p !== reading.point && (
                  <Button size="small" onClick={() => setReading({ point: p })}>Show it on the map</Button>
                )}
                <Button size="small" onClick={() => { setReading({ point: p, hint: null }); setByHand(each); }}>
                  Place it by hand
                </Button>
                <AnswerButton
                  size="small" busy={answer.busy}
                  onClick={() => place(each, each, "kept at the list's point", SAID.keptListPoint)}
                >
                  Keep the list&apos;s point
                </AnswerButton>
              </Stack>
            </Box>
          ))}
        </Stack>
      </CardContent>
      {byHand && (
        <PointPreviewDialog
          open
          onClose={() => setByHand(null)}
          name={byHand.name ?? byHand.ref ?? 'Unnamed component'}
          latitude={byHand.latitude}
          longitude={byHand.longitude}
          correction={{
            place: {
              placeId: byHand.placeId, experienceId: item.id, objectName: item.name,
              name: byHand.name, latitude: byHand.latitude, longitude: byHand.longitude,
            },
            onDone: (message) => { answered(byHand); setByHand(null); onDone(message); },
          }}
        />
      )}
    </Card>
  );
}

/**
 * The question to the full OpenStreetMap, for a point the layer offered no
 * namesake (#2243): a button until it is asked, and once asked with the
 * point's name and coordinate as they are, what it found or that it found
 * nothing. A point with a namesake from the layer is offered none.
 */
function NamesakesLine({ point, asking, failed, onAsk }: {
  point: ApproximatePoint;
  asking: boolean;
  failed: boolean;
  onAsk: () => void;
}) {
  // A point with no name has nothing to be named like, and the server answers
  // it with nothing to ask.
  if (point.name === null || point.hints.some(h => h.source === 'osm-name')) return null;
  if (point.namesAsked) {
    return (
      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
        OpenStreetMap maps nothing named like it within 2 km.
      </Typography>
    );
  }
  return (
    <Box sx={{ mt: 1 }}>
      <Button size="small" variant="text" disabled={asking} onClick={onAsk}>
        {asking ? 'Asking OpenStreetMap…' : 'Ask OpenStreetMap by name'}
      </Button>
      {failed && (
        <Typography variant="caption" color="error" display="block">
          OpenStreetMap did not answer. Try again later.
        </Typography>
      )}
    </Box>
  );
}
