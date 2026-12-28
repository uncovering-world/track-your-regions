import { useCallback, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { foldLabel } from '@tyr/shared/labels';
import { useAuth } from '../../hooks/useAuth';
import { useViewedTreasures, useVisitWritePending } from '../../hooks/useVisitedExperiences';
import { useWorkKinds } from '../../hooks/useWorkKinds';
import type { ExperienceTreasure, NoLongerWork } from '../../api/experiences';
import type { WorkKind } from '../../utils/worksByKind';
import { NoLongerWorks } from '../shared/NoLongerWorks';
import { mayDraw, PictureWall } from '../shared/PictureWall';
import { WorkSearch } from '../shared/WorkSearch';
import { WorkKindChips } from '../shared/WorkKindChips';
import { WorkRow, WorkTile } from './WorkTile';
import { LazyWorkDialog } from './LazyWorkDialog';

/** A museum's best, about five rows of them, before asking for the rest. */
const FIRST_WORKS = 14;

interface ArtworksListProps {
  contents: ExperienceTreasure[];
  total: number;
  /** The works that left on a known day, for the folded section after the list (#2622). */
  noLonger?: NoLongerWork[];
  experienceId: number;
  /**
   * The kind of the list the place was opened from, which decides what its
   * holdings are called and, for a place in several kinds, which kinds' works
   * are listed; null for a place opened from every kind, which lists them all.
   */
  kindId?: number | null;
  /** Every kind of the place; with two or more, the works are chosen by kind (#1263). */
  placeKinds?: WorkKind[];
  /** A curator's way into correcting one of these works (#731); absent for everyone else. */
  onCorrect?: (work: ExperienceTreasure) => void;
}

/**
 * What a place holds, by its pictures (ADR-0314): the best known first and larger, then the
 * works without a picture by name. A work opens large, with everything the catalogue says of it.
 */
export function ArtworksList({ contents, total, noLonger = [], experienceId, kindId, placeKinds, onCorrect }: ArtworksListProps) {
  const { isAuthenticated } = useAuth();
  const { viewedIds, markViewed, unmarkViewed } = useViewedTreasures(experienceId);
  const waits = useVisitWritePending();
  const [showsAll, setShowsAll] = useState(false);
  const [typed, setTyped] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const { severalKinds, chips, shown, noun, toggle, shownLeft: left } = useWorkKinds(experienceId, contents, placeKinds, kindId ?? null, noLonger);

  const listed = severalKinds ? shown.length : total;
  // Of what is listed: a work ticked before it left is counted under "No longer here", not here.
  const seen = shown.filter(work => viewedIds.has(work.id)).length;
  const famous = shown.filter(work => work.is_iconic).length;
  const typedWords = foldLabel(typed.trim());
  const found = typedWords === '' ? shown : shown.filter(work => [work.name, ...work.artists].some(words => foldLabel(words).includes(typedWords)));
  const pictured = found.filter(work => mayDraw(work.image_url));
  const ordered = [...pictured, ...found.filter(work => !mayDraw(work.image_url))];
  const drawn = showsAll || typedWords !== '' ? ordered : ordered.slice(0, FIRST_WORKS);
  const tiles = drawn.slice(0, pictured.length);
  const rows = drawn.slice(tiles.length);
  const opened = openId === null ? undefined : ordered.find(work => work.id === openId);

  const tick = useCallback((id: number) => {
    if (viewedIds.has(id)) unmarkViewed(id);
    else markViewed({ treasureId: id, experienceId });
  }, [viewedIds, unmarkViewed, markViewed, experienceId]);
  const tickWork = useCallback((work: ExperienceTreasure) => tick(work.id), [tick]);
  const open = useCallback((work: ExperienceTreasure) => setOpenId(work.id), []);
  const of = (work: ExperienceTreasure) => {
    const isSeen = viewedIds.has(work.id);
    return { work, seen: isSeen, canTick: isAuthenticated && (isSeen || work.tickable), waits, onTick: tickWork };
  };

  return (
    <Box component="section" aria-label={`Notable ${noun}`} sx={{ mt: 3, mb: 2 }}>
      {/* Where every work left there is no heading over nothing: the fold below says what there was. */}
      {contents.length > 0 && (
        <Box sx={{ mb: 1.5 }}>
          <Typography variant="h6" component="h3">{`Notable ${noun}`}</Typography>
          <Typography variant="body2" color="text.secondary">
            {isAuthenticated ? `You saw ${seen} of ${listed}` : `${listed} in all`}
            {famous > 0 && famous < listed && (isAuthenticated ? `. Famous: ${famous}` : `, ${famous} of them famous`)}
          </Typography>
        </Box>
      )}
      {severalKinds && <WorkKindChips chips={chips} onToggle={toggle} />}
      {(shown.length > FIRST_WORKS || typed !== '') && <WorkSearch value={typed} onChange={setTyped} sx={{ width: '100%', mt: severalKinds ? 1 : 0, mb: 1.5 }} />}
      {found.length === 0 && shown.length > 0 && <Typography color="text.secondary" role="status">{`None of the ${shown.length} ${noun} here has that title or artist.`}</Typography>}
      {tiles.length > 0 && (
        <PictureWall works={tiles} opensLarge>
          {(work, height) => <WorkTile {...of(work)} onOpen={open} height={height} />}
        </PictureWall>
      )}
      {rows.length > 0 && <Box sx={{ mt: tiles.length > 0 ? 2 : 0 }}>{rows.map(work => <WorkRow key={work.id} {...of(work)} onOpen={open} />)}</Box>}
      {drawn.length < ordered.length && (
        <Button variant="outlined" color="inherit" fullWidth sx={{ mt: 2 }} onClick={() => setShowsAll(true)}>{`Show all ${listed} ${noun}`}</Button>
      )}
      <NoLongerWorks works={left} isAuthenticated={isAuthenticated} viewedIds={viewedIds} onToggleViewed={tick} toggleDisabled={waits} />
      {opened && (
        <LazyWorkDialog {...of(opened)} works={ordered} venueId={experienceId} onShow={setOpenId} onClose={() => setOpenId(null)} onCorrect={onCorrect} />
      )}
    </Box>
  );
}
