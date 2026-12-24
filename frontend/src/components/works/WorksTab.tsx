import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Link, Menu, MenuItem, Typography } from '@mui/material';
import type { RegionWork } from '../../api/experiences';
import { useAuth } from '../../hooks/useAuth';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import { useRegionWorks } from '../../hooks/useRegionWorks';
import { useViewedTreasures, useVisitWritePending } from '../../hooks/useVisitedExperiences';
import { LazyWorkDialog } from '../ExperienceList/LazyWorkDialog';
import { WorkRow, WorkTile } from '../ExperienceList/WorkTile';
import { ChoiceMenu } from '../shared/ChoiceMenu';
import { LazyVisitRemovedLine } from '../shared/lazyVisitTrips';
import { LoadingSpinner } from '../shared/LoadingSpinner';
import { mayDraw, PictureWall } from '../shared/PictureWall';
import { WorkSearch } from '../shared/WorkSearch';

/**
 * The works a traveller can see in the region, from every place that shows one (ADR-0314): the best
 * known first, by their pictures, each with the place it is in. The map draws those places.
 */
export function WorksTab() {
  const { regionId, setSelectedExperienceId, experiencesLoading, getExperienceById } = useExperienceContext();
  const { isAuthenticated } = useAuth();
  const { viewedIds, markViewed, unmarkViewed } = useViewedTreasures();
  const waits = useVisitWritePending();
  const [typed, setTyped] = useState('');
  // Held for the region it was chosen in: a museum of Vienna shows nothing in Tuscany.
  const [chosen, setChosen] = useState<{ regionId: number | null; venueId: number | null }>({ regionId, venueId: null });
  const venueId = chosen.regionId === regionId ? chosen.venueId : null;
  const search = useDebouncedValue(typed.trim(), 250);
  const read = useRegionWorks(regionId, { venueId, search });
  const { works, total, venues } = read;
  const [openId, setOpenId] = useState<number | null>(null);
  const [asks, setAsks] = useState<{ work: RegionWork; at: HTMLElement } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [regionId, venueId, search]);

  const tick = useCallback((work: RegionWork, at: HTMLElement) => {
    if (viewedIds.has(work.id)) unmarkViewed(work.id);
    else if (work.shown_at.length === 1) markViewed({ treasureId: work.id, experienceId: work.shown_at[0].id });
    else setAsks({ work, at });
  }, [viewedIds, unmarkViewed, markViewed]);
  const of = (work: RegionWork) => ({ work, seen: viewedIds.has(work.id), canTick: isAuthenticated, waits, onTick: tick });

  const pictured = useMemo(() => works.filter(work => mayDraw(work.image_url)), [works]);
  const ordered = useMemo(() => [...pictured, ...works.filter(work => !mayDraw(work.image_url))], [pictured, works]);
  const opened = ordered.find(work => work.id === openId);
  // The next page is read a little before the last work on hand is reached, so the row of works goes on.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = read;
  const show = useCallback((id: number) => {
    setOpenId(id);
    if (hasNextPage && !isFetchingNextPage && ordered.findIndex(work => work.id === id) >= ordered.length - 6) void fetchNextPage();
  }, [ordered, hasNextPage, isFetchingNextPage, fetchNextPage]);
  const open = useCallback((work: RegionWork) => show(work.id), [show]);
  // The map draws from the region's list, which can end early and leaves out what a crowded city crowds out.
  const offMap = experiencesLoading ? 0 : venues.filter(venue => getExperienceById(venue.id) === undefined).length;
  const venueName = venues.find(venue => venue.id === venueId)?.name;

  if (read.isLoading) return <LoadingSpinner size={24} />;
  if (read.isError && works.length === 0) {
    return (
      <Box sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
        <Typography color="text.secondary">The works could not be loaded.</Typography>
        <Button variant="outlined" color="inherit" sx={{ mt: 1.5 }} onClick={() => void read.refetch()}>Try again</Button>
      </Box>
    );
  }
  if (venues.length === 0) {
    return <Typography color="text.secondary" sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>No works are listed here yet.</Typography>;
  }
  return (
    <>
      <Box role="group" aria-label="Which works to list" sx={{ flexShrink: 0, display: 'flex', gap: 1, px: { xs: 2, sm: 3 }, py: 1.5 }}>
        <WorkSearch value={typed} onChange={setTyped} sx={{ flex: '1 1 0', minWidth: 0 }} />
        {venues.length > 1 && (
          <ChoiceMenu
            label={venueName ?? 'Every place'}
            sx={{ flex: '0 1 auto', minWidth: 0, maxWidth: '50%' }}
            options={[
              { key: 'every', label: 'Every place', on: venueId === null, pick: () => setChosen({ regionId, venueId: null }) },
              ...venues.map(venue => ({
                key: String(venue.id), label: venue.name, count: venue.works, on: venue.id === venueId, pick: () => setChosen({ regionId, venueId: venue.id }),
              })),
            ]}
          />
        )}
      </Box>
      <Box ref={scrollRef} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: { xs: 2, sm: 3 }, pb: 3 }}>
        <Box sx={{ mb: 1.5, color: 'text.secondary' }}>
          <Typography aria-live="polite">{countWords(total)}</Typography>
          {offMap > 0 && <Typography variant="body2">{offMapWords(offMap, venues.length)}</Typography>}
        </Box>
        <PictureWall works={pictured} opensLarge>
          {(work, height) => (
            <WorkTile {...of(work)} onOpen={open} height={height}><ShownAt work={work} onPlace={setSelectedExperienceId} onMany={open} /></WorkTile>
          )}
        </PictureWall>
        {ordered.slice(pictured.length).map(work => (
          <WorkRow key={work.id} {...of(work)} onOpen={open}><ShownAt work={work} onPlace={setSelectedExperienceId} onMany={open} /></WorkRow>
        ))}
        {hasNextPage && (
          <Button variant="outlined" color="inherit" fullWidth sx={{ mt: 2 }} disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            Show more works
          </Button>
        )}
      </Box>
      {/* The Undo of an untick that took trips with it (#2120). */}
      <Box sx={{ flexShrink: 0, px: { xs: 2, sm: 3 }, bgcolor: 'background.shade50' }}><LazyVisitRemovedLine scope={regionId} /></Box>
      {opened && (
        <LazyWorkDialog
          {...of(opened)}
          works={ordered}
          total={total}
          venueId={opened.shown_at.length === 1 ? opened.shown_at[0].id : null}
          onShow={show}
          onClose={() => setOpenId(null)}
        >
          <Typography sx={{ mt: 1 }}>
            {'Shown at '}
            {opened.shown_at.map((venue, index) => (
              <span key={venue.id}>
                {index > 0 && (index === opened.shown_at.length - 1 ? ' and ' : ', ')}
                <PlaceButton name={venue.name} onClick={() => { setOpenId(null); setSelectedExperienceId(venue.id); }} />
              </span>
            ))}
          </Typography>
        </LazyWorkDialog>
      )}
      {/* A print hangs in several museums, and seeing it is a visit to one of them (#2120). */}
      <Menu anchorEl={asks?.at} open={asks !== null} onClose={() => setAsks(null)} slotProps={{ list: { 'aria-label': 'Where did you see it?', subheader: <Typography sx={{ px: 2, py: 1, fontWeight: 600 }}>Where did you see it?</Typography> } }}>
        {asks?.work.shown_at.map(venue => (
          <MenuItem key={venue.id} onClick={() => { markViewed({ treasureId: asks.work.id, experienceId: venue.id }); setAsks(null); }}>{venue.name}</MenuItem>
        ))}
      </Menu>
    </>
  );
}

function countWords(total: number): string {
  if (total === 0) return 'No work here is called that.';
  return total === 1 ? '1 work' : `${total.toLocaleString()} works, the best known first`;
}

const offMapWords = (missing: number, all: number): string =>
  `${missing} of the ${all} places with works ${missing === 1 ? 'is' : 'are'} not drawn on the map. The name under a work opens its place.`;

const PlaceButton = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <Link component="button" type="button" color="inherit" onClick={onClick} sx={{ font: 'inherit', textAlign: 'left', verticalAlign: 'baseline', textDecorationColor: 'color-mix(in srgb, currentColor 40%, transparent)', '&:hover': { textDecorationColor: 'currentColor' } }}>{name}</Link>
);

/** The place that shows a work, as the way to it; how many do, where it is more than one. */
function ShownAt({ work, onPlace, onMany }: { work: RegionWork; onPlace: (id: number) => void; onMany: (work: RegionWork) => void }) {
  const [first, ...others] = work.shown_at;
  return (
    <Box sx={{ typography: 'caption', lineHeight: 1.35 }}>
      {others.length === 0
        ? <PlaceButton name={first.name} onClick={() => onPlace(first.id)} />
        : <PlaceButton name={`In ${work.shown_at.length} places here`} onClick={() => onMany(work)} />}
    </Box>
  );
}
