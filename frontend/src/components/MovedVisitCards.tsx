/**
 * A tick an edit of the world view moved (#2653, ADR-0219 decision 6): the
 * traveller ticked Tuscany, the view's editors divided it, and the visit now
 * counts as somewhere in Central Italy. The card stands above the list of the
 * region the visit moved to, and above the view's first list, until it is
 * answered. It opens with the visit, then says what happened in one sentence,
 * then asks: "Tuscany was divided in three on 8 Dec. For now your visit counts
 * as somewhere in Central Italy. Which were you in?". The regions are toggles,
 * several may be picked, and one button records them: "Save: in Siena and
 * Maremma". "Leave it in Central Italy" records at once. Where nothing took
 * the region's place the card says so and has one button.
 *
 * The traveller's own data, read from their own visits only.
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Box, Button, Card, CardContent, Menu, MenuItem, Stack, Typography } from '@mui/material';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import CheckIcon from '@mui/icons-material/Check';

import { answerMovedRegionVisit, fetchMovedRegionVisits, type MovedRegionVisit } from '../api/visited';
import { queryKeys } from '../api/queryKeys';
import { useAuth } from '../hooks/useAuth';
import { formatApproximateDate, formatDayMonth } from '../utils/dateFormat';
import { ChoiceButton, saveLabel } from './shared/ReasonPick';

/** Past this many regions offered, they are a ▾ list rather than a row of toggles. */
const TOGGLES_AT_MOST = 3;

const COUNT_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** "Siena", "Siena and Maremma", "Florence, Siena and Maremma". */
function namesWords(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "You marked it on 3 Dec, with a trip in 2015". */
function markedWords(visit: MovedRegionVisit): string {
  const marked = visit.markedAt ? `You marked it on ${formatDayMonth(visit.markedAt)}` : 'You marked it';
  if (visit.trips.length === 0) return marked;
  if (visit.trips.length > 1) return `${marked}, with ${visit.trips.length.toLocaleString()} trips`;
  const [trip] = visit.trips;
  return trip.year === null ? `${marked}, with a trip` : `${marked}, with a trip in ${formatApproximateDate(trip)}`;
}

/** What stays with the visit, the card's quiet last line; none where there is nothing. */
function keptWords(visit: MovedRegionVisit): string | null {
  let trips: string | null = null;
  if (visit.trips.length > 0) trips = visit.trips.length === 1 ? 'Your trip' : 'Your trips';
  const note = visit.notes ? 'your note' : null;
  if (trips && note) return `${trips} and ${note} stay with the visit.`;
  if (trips) return `${trips} ${visit.trips.length === 1 ? 'stays' : 'stay'} with the visit.`;
  if (note) return 'Your note stays with the visit.';
  return null;
}

/**
 * What the edit did to the region, by its act: "was divided in three",
 * "was merged into the region above it". The region a merge or a flatten put
 * it in is not named: the visit keeps the first change that moved it, and may
 * have moved on since. A region deleted with its children kept is divided
 * among them; one deleted with its land is no longer on the map.
 */
function editWords(visit: MovedRegionVisit, act: NonNullable<MovedRegionVisit['change']>['act']): string {
  const count = visit.offers.length;
  if (act === 'merged') return 'was merged into the region above it';
  if (act === 'flattened') return 'was folded into the region above it';
  if (count > 1) return `was divided in ${COUNT_WORDS[count] ?? count.toLocaleString()}`;
  if (count === 1) return `was replaced by ${visit.offers[0].name}`;
  if (act === 'pruned') return 'was taken off this map';
  return 'was changed';
}

/**
 * What happened, in one sentence, and what the visit counts as now. A visit
 * whose whole world view was deleted moved to another view, which the
 * sentence names.
 */
function happenedWords(visit: MovedRegionVisit): string {
  const lead = visit.offers.length > 0 ? 'For now your visit' : 'Your visit now';
  if (!visit.change) {
    return `The world view that held ${visit.formerRegionName} was deleted. `
      + `${lead} counts as somewhere in ${visit.regionName}, on ${visit.worldViewName}.`;
  }
  const now = `${lead} counts as somewhere in ${visit.regionName}.`;
  if (visit.change.act === 'deleted' && visit.offers.length === 0) {
    return `${visit.formerRegionName} is no longer on this map. ${now}`;
  }
  return `${visit.formerRegionName} ${editWords(visit, visit.change.act)} on ${formatDayMonth(visit.change.decidedAt)}. ${now}`;
}

/** The regions offered past `TOGGLES_AT_MOST`, as a ▾ list whose picked ones carry a check mark. */
function OfferMenu({ visit, picked, busy, onToggle }: {
  visit: MovedRegionVisit; picked: ReadonlySet<number>; busy: boolean; onToggle: (id: number) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const chosen = visit.offers.filter((offer) => picked.has(offer.id)).map((offer) => offer.name);
  return (
    <>
      <ChoiceButton on={chosen.length > 0} disabled={busy} aria-haspopup="menu" aria-expanded={!!anchor}
        endIcon={<ArrowDropDownIcon />} onClick={(event) => setAnchor(event.currentTarget)}>
        {chosen.length > 0 ? namesWords(chosen) : 'Pick the regions'}
      </ChoiceButton>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {visit.offers.map((offer) => (
          <MenuItem key={offer.id} selected={picked.has(offer.id)} onClick={() => onToggle(offer.id)}>
            <Box component="span" sx={{ width: 24, display: 'inline-flex' }}>
              {picked.has(offer.id) && <CheckIcon fontSize="small" />}
            </Box>
            {offer.name}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

function MovedVisitCard({ visit, onAnswered }: { visit: MovedRegionVisit; onAnswered: () => void }) {
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const answer = useMutation({
    mutationKey: queryKeys.visited.write,
    mutationFn: (regionIds: number[]) => answerMovedRegionVisit(visit.regionId, regionIds),
    onSuccess: onAnswered,
  });
  const busy = answer.isPending;
  const toggle = (id: number) => setPicked((now) => {
    const next = new Set(now);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const chosen = visit.offers.filter((offer) => picked.has(offer.id));
  const kept = keptWords(visit);
  const leave = `${visit.offers.length === 0 ? 'Keep' : 'Leave'} it in ${visit.regionName}`;

  return (
    <Card variant="outlined" sx={{ mb: 1.5 }}>
      <CardContent sx={{ '&:last-child': { pb: 1.5 } }}>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 700 }}>
          Your visit to {visit.formerRegionName}
        </Typography>
        <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{markedWords(visit)}</Typography>
        <Typography sx={{ fontSize: 14, mt: 1 }}>{happenedWords(visit)}</Typography>
        {visit.offers.length > 0 && (
          <>
            <Typography sx={{ fontSize: 15, fontWeight: 600, mt: 1.5, mb: 1 }}>
              {visit.offers.length === 1 ? `Were you in ${visit.offers[0].name}?` : 'Which were you in?'}
            </Typography>
            <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
              {visit.offers.length > TOGGLES_AT_MOST
                ? <OfferMenu visit={visit} picked={picked} busy={busy} onToggle={toggle} />
                : visit.offers.map((offer) => (
                  <ChoiceButton key={offer.id} on={picked.has(offer.id)} disabled={busy}
                    startIcon={picked.has(offer.id) ? <CheckIcon /> : undefined} onClick={() => toggle(offer.id)}>
                    {offer.name}
                  </ChoiceButton>
                ))}
            </Stack>
          </>
        )}
        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1, mt: 1.5, alignItems: 'center' }}>
          {visit.offers.length > 0 && (
            <Button variant="contained" disabled={busy || chosen.length === 0} sx={{ textTransform: 'none' }}
              onClick={() => answer.mutate(chosen.map((offer) => offer.id))}>
              {saveLabel(chosen.length > 0 ? `in ${namesWords(chosen.map((offer) => offer.name))}` : null)}
            </Button>
          )}
          <Button variant={visit.offers.length === 0 ? 'contained' : 'text'} disabled={busy}
            sx={{ textTransform: 'none' }} onClick={() => answer.mutate([])}>
            {leave}
          </Button>
        </Stack>
        {answer.isError && (
          <Typography role="alert" sx={{ fontSize: 13, color: 'error.main', mt: 1 }}>
            Your answer was not saved, and the visit stays where it is. Try again.
          </Typography>
        )}
        {kept && <Typography sx={{ fontSize: 13, color: 'text.secondary', mt: 1 }}>{kept}</Typography>}
      </CardContent>
    </Card>
  );
}

/**
 * The reader's moved ticks in the world view `worldViewId` that stand on one
 * of `regionIds`, the region whose list is shown and the one selected, or, on
 * the view's first list (`regionIds` null), every one of the view: shown at
 * once, where the traveller lands.
 */
export function MovedVisitCards({ worldViewId, regionIds }: {
  worldViewId: number | undefined; regionIds: readonly number[] | null;
}) {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();
  const { data = [] } = useQuery({
    queryKey: queryKeys.visited.movedRegions(user?.id, worldViewId),
    queryFn: fetchMovedRegionVisits,
    enabled: isAuthenticated && worldViewId !== undefined,
    staleTime: 30000,
  });
  const shown = data.filter((visit) => visit.worldViewId === worldViewId
    && (regionIds === null || regionIds.includes(visit.regionId)));
  if (shown.length === 0) return null;
  const answered = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.visited.regions(user?.id, worldViewId) });
  };
  return (
    <>
      {shown.map((visit) => <MovedVisitCard key={visit.regionId} visit={visit} onAnswered={answered} />)}
    </>
  );
}
