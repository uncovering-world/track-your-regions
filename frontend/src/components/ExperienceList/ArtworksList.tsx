import { useState } from 'react';
import { Box, ButtonBase, Typography, Checkbox, IconButton, Link, Tooltip } from '@mui/material';
import EditNoteIcon from '@mui/icons-material/EditNote';
import EventNoteIcon from '@mui/icons-material/EventNote';
import { useExperienceContext, toThumbnailUrl } from '../../hooks/useExperienceContext';
import { useAuth } from '../../hooks/useAuth';
import { useViewedTreasures, useVisitWritePending } from '../../hooks/useVisitedExperiences';
import type { ExperienceTreasure, NoLongerWork } from '../../api/experiences';
import { NoLongerWorks } from '../shared/NoLongerWorks';
import type { ArtworkPreview } from '../../hooks/useExperienceContext';
import { WorkThumbnail } from '../shared/WorkThumbnail';
import { FindOriginLine } from '../shared/FindOriginLine';
import { creatorsBrief } from '../../utils/creatorList';
import { madeWords } from '../shared/periodWords';
import { safeHref } from '../../utils/safeHref';
import { claimLabel } from '../../utils/workClaims';
import type { WorkKind } from '../../utils/worksByKind';
import { useWorkKinds } from '../../hooks/useWorkKinds';
import { WorkKindChips, WorkKindDots } from '../shared/WorkKindChips';
import { ARTWORKS_INITIAL_LIMIT } from './utils';
import { useReaderEdition } from '../shared/WikipediaArticleLink';
import { wikipediaWords } from '../../utils/wikidataLinks';
import { LazyTripsSection, LazyVisitDateLine } from '../shared/lazyVisitTrips';
import { workRowKey } from '../shared/visitRemovals';

/**
 * One work in the list: its picture, whether this reader has seen it, and whose photograph it is.
 *
 * A component rather than a block inside the loop because the row holds state:
 * whether its picture actually arrived. An `onError` that hid the `<img>` and
 * left everything else standing would leave a photographer credited under
 * nothing — and on some sources a picture failing to load is the common case
 * rather than the edge one (#557).
 */
function ArtworkRow({
  content, venueId, placeKinds, isViewed, isAuthenticated, onToggleViewed, toggleDisabled, tripsOpen, onToggleTrips,
  setArtworkPreview, onCorrect,
}: {
  content: ExperienceTreasure;
  /** The venue whose list this is: where the work was seen, which a trip added here names (#2653). */
  venueId: number;
  /** The place's kinds, where it has several: the work is marked with those that hold it (#1263). */
  placeKinds?: WorkKind[];
  isViewed: boolean;
  isAuthenticated: boolean;
  onToggleViewed: (e: React.MouseEvent) => void;
  /** A visit write of the traveller is on its way: seeing a work writes its venue's visit, so this waits for it (#2120). */
  toggleDisabled: boolean;
  /** The traveller's trips to see the work are open under its row. */
  tripsOpen: boolean;
  onToggleTrips: () => void;
  setArtworkPreview: (preview: ArtworkPreview | null) => void;
  /** A curator's way into correcting this work; absent for everyone else. */
  onCorrect?: (work: ExperienceTreasure) => void;
}) {
  const [failed, setFailed] = useState(false);
  // The normalised URL, not the stored one, decides whether there is a picture:
  // `toThumbnailUrl` answers with an empty string for a host we do not trust, and
  // `WorkThumbnail` draws nothing for that. The same rule `CardHead` and
  // `WorksPreview` state; it guards the next source rather than this one, since
  // every treasure image stored today is a Commons `Special:FilePath` URL.
  const url = content.image_url ? toThumbnailUrl(content.image_url) : '';
  // The article a works run chose (#1608, #2717): English where the work has
  // one, else the one read most; none where it has
  // none, or no run has read it yet, and then no link: never a guess.
  const stored = content.wikipedia_url;
  // The same article in the reader's first language ahead of English, where its item has one (#2209).
  const edition = useReaderEdition(stored);
  const article = safeHref(edition?.url ?? stored);
  const words = wikipediaWords(edition, stored);

  return (
    <Box
      sx={{
        borderBottom: '1px solid',
        borderColor: 'divider',
        '&:last-child': { borderBottom: 0 },
      }}
    >
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        px: 1.5,
        py: 1,
        // The row's own action, shown when the row is: a quiet list of a
        // museum's holdings is what a reader wants, and a curator meets the
        // control by reaching the row they were going to correct anyway.
        '&:hover .work-correct, &:focus-within .work-correct': { opacity: 1 },
      }}
    >
      {/* A work the reader may not mark seen, one a curator's list shows
          before it is published (#2856), offers no box, as an untickable
          region offers none; a box ticked before stays to untick. */}
      {isAuthenticated && !(isViewed || content.tickable) && <Box sx={{ width: 24, flexShrink: 0 }} />}
      {isAuthenticated && (isViewed || content.tickable) && (
        <Checkbox
          size="small"
          checked={isViewed}
          // Named for the reason the places list states: unlabelled, this is
          // announced as "checkbox, not checked" and names neither the work nor
          // what ticking it says about it.
          inputProps={{
            'aria-label': isViewed
              ? `${content.name} — mark as not seen`
              : `${content.name} — mark as seen`,
          }}
          onClick={onToggleViewed}
          disabled={toggleDisabled}
          sx={{ p: 0.25, flexShrink: 0, '&.Mui-checked': { color: 'success.main' } }}
        />
      )}
      <WorkThumbnail
        url={url}
        // From the stored value, not from `url`: sizing an answer again
        // double-sizes it (the note on `previewUrl`).
        previewUrl={content.image_url ? toThumbnailUrl(content.image_url, 500) : ''}
        alt={content.name}
        credit={content.image_credit}
        failed={failed}
        onFailed={() => setFailed(true)}
        onPreview={setArtworkPreview}
        dim={isViewed}
        enlargeUrl={content.image_url}
      />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography
          variant="body2"
          sx={{
            fontWeight: 500,
            lineHeight: 1.3,
            textDecoration: isViewed ? 'line-through' : 'none',
            color: isViewed ? 'text.secondary' : 'text.primary',
          }}
          noWrap
        >
          {placeKinds && <WorkKindDots kindIds={content.kind_ids} placeKinds={placeKinds} />}
          {content.name}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5, minWidth: 0 }}>
          {/* One line, but where a maker is held by attribution: cut short, "Jan van Eyck and Hubert van Eyck (…" loses the word (ADR-0320). */}
          <Typography variant="caption" color="text.secondary" noWrap={content.attributed_artists.length === 0} sx={{ minWidth: 0 }}>
            {[creatorsBrief(content.artists, content.attributed_artists, content.artists_curated),
              // When it was made as precisely as its source states it: the
              // Borghese Gladiator "about 100 BC", the Mona Lisa "1503" (`madeWords`).
              madeWords(content.made), content.treasure_type]
              .filter(Boolean).join(' · ')}
          </Typography>
          {/* The work's article, in words and kept whole at the end of the line
              (#1191); the name above stays plain text, so it can be selected. */}
          {article && (
            // Named for the work, keeping the word on screen (WCAG 2.5.3): a museum's
            // card lists dozens, and a links list of "Wikipedia" alone names none.
            <Link href={article} target="_blank" rel="noopener noreferrer" variant="caption"
              aria-label={`${content.name} on ${words}`}
              onClick={(event) => event.stopPropagation()} sx={{ flexShrink: 0 }}>
              {words}
            </Link>
          )}
        </Box>
        {/* Where it comes from, for the works that are finds. Its own line
            rather than another term in the row above, which is the
            makers-and-date line a painting fills and a find usually leaves
            empty. */}
        <FindOriginLine content={content} />
        {/* The word that says a curator already answered for one of this work's
            fields — without it a title somebody fixed reads as the source's. */}
        {claimLabel(content.curated_fields) && (
          <Typography variant="caption" color="primary" sx={{ display: 'block' }}>
            {claimLabel(content.curated_fields)}
          </Typography>
        )}
      </Box>
      {onCorrect && (
        <Tooltip title="Correct this work">
          <IconButton
            size="small"
            className="work-correct"
            aria-label={`Correct ${content.name}`}
            onClick={(e) => { e.stopPropagation(); onCorrect(content); }}
            sx={{ opacity: 0, transition: 'opacity .12s', flexShrink: 0 }}
          >
            <EditNoteIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
      {isAuthenticated && isViewed && (
        <Tooltip title="Your trips">
          <IconButton
            size="small"
            aria-label={`Your trips to see ${content.name}`}
            aria-expanded={tripsOpen}
            onClick={(e) => { e.stopPropagation(); onToggleTrips(); }}
            sx={{ flexShrink: 0, color: tripsOpen ? 'primary.main' : 'action.active' }}
          >
            <EventNoteIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Box>
    {isAuthenticated && (
      <Box sx={{ px: 1.5 }}>
        <LazyVisitDateLine at={workRowKey(content.id)} />
        {isViewed && tripsOpen && <LazyTripsSection visitOf={{ of: 'work', id: content.id }} venueId={venueId} />}
      </Box>
    )}
    </Box>
  );
}

interface ArtworksListProps {
  contents: ExperienceTreasure[];
  total: number;
  /** The works that left on a known day, for the folded section after the list (#2622). */
  noLonger?: NoLongerWork[];
  experienceId: number;
  /**
   * The kind of the list the card was opened from, which decides what its
   * holdings are called and, for a place in several kinds, which kinds' works
   * are listed; null on the card above the groups, which lists them all.
   */
  kindId?: number | null;
  /** Every kind of the place; with two or more, the works are chosen by kind (#1263). */
  placeKinds?: WorkKind[];
  /** A curator's way into correcting one of these works (#731); absent for everyone else. */
  onCorrect?: (work: ExperienceTreasure) => void;
  /** Told before paint when the works that left open or shut, for the virtualised list's row. */
  onHeightChange?: () => void;
}

export function ArtworksList({
  contents, total, noLonger = [], experienceId, kindId, placeKinds, onCorrect, onHeightChange,
}: ArtworksListProps) {
  const { setArtworkPreview } = useExperienceContext();
  const { isAuthenticated } = useAuth();
  const { viewedIds, markViewed, unmarkViewed } = useViewedTreasures(experienceId);
  const visitWritePending = useVisitWritePending();
  // Showing every work does not change the row's height, and so reports nothing:
  // this list is a 300 px scroller, and the link that reveals the rest only exists
  // once there are more than ten of them — which already overflows it. The box is
  // at its cap before the click and at its cap after.
  const [showAll, setShowAll] = useState(false);
  // The one work whose trips are open under its row.
  const [tripsOf, setTripsOf] = useState<number | null>(null);
  // The works of the chosen kinds, each once, for a place in several (#1263).
  // What this box calls what it holds is decided by the same rule Discover
  // reads, so the heading and the control that opens the rest of the list name
  // the same things on both surfaces (`holdingsNoun`, #885).
  const { severalKinds, chips, shown, noun: holdings, toggle, shownLeft: left } = useWorkKinds(
    experienceId, contents, placeKinds, kindId ?? null, noLonger,
  );
  const listed = severalKinds ? shown.length : total;
  // What was seen of what is listed, so the heading never says more seen than shown:
  // a work ticked before it left is counted under "No longer here", not here.
  const seenCount = shown.filter(work => viewedIds.has(work.id)).length;
  const displayContents = showAll ? shown : shown.slice(0, ARTWORKS_INITIAL_LIMIT);
  const hasMore = listed > ARTWORKS_INITIAL_LIMIT;

  const handleToggleViewed = (treasureId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (viewedIds.has(treasureId)) {
      unmarkViewed(treasureId);
    } else {
      markViewed({ treasureId, experienceId });
    }
  };

  return (
    <Box sx={{ mb: 2 }}>
      {/* Where every work left, no "(0)" heading: the fold below says what there was. */}
      {contents.length > 0 && (
        <Typography variant="caption" color="text.secondary" sx={{ mb: 1, display: 'block', fontWeight: 600 }}>
          Notable {holdings} ({listed})
          {isAuthenticated && seenCount > 0 && ` · ${seenCount} seen`}
        </Typography>
      )}
      {severalKinds && <WorkKindChips chips={chips} onToggle={toggle} />}
      {displayContents.length > 0 && (
        <Box
          sx={{
            bgcolor: 'background.paper',
            borderRadius: 1,
            border: '1px solid',
            borderColor: 'divider',
            maxHeight: 300,
            overflowY: 'auto',
          }}
        >
          {displayContents.map((content) => (
            <ArtworkRow
              key={content.id}
              content={content}
              venueId={experienceId}
              placeKinds={severalKinds ? placeKinds : undefined}
              isViewed={viewedIds.has(content.id)}
              isAuthenticated={isAuthenticated}
              onToggleViewed={(e) => handleToggleViewed(content.id, e)}
              toggleDisabled={visitWritePending}
              tripsOpen={tripsOf === content.id}
              onToggleTrips={() => setTripsOf(open => (open === content.id ? null : content.id))}
              setArtworkPreview={setArtworkPreview}
              onCorrect={onCorrect}
            />
          ))}
          {hasMore && !showAll && (
            // A real control, like its Discover twin: works past the first ten are not
            // rendered at all until this is pressed, so as a `<div onClick>` it capped a
            // keyboard reader at ten of a museum's holdings with no way past. The role,
            // the tab stop, the Enter/Space handlers and the theme's focus ring all come
            // with `ButtonBase`; `component="div"` because this sits inside a list.
            <ButtonBase
              component="div"
              onClick={() => setShowAll(true)}
              sx={{
                display: 'block',
                width: '100%',
                textAlign: 'center',
                py: 0.5,
                cursor: 'pointer',
                '&:hover': { bgcolor: 'action.hover' },
              }}
            >
              <Typography variant="caption" color="primary">
                Show all {listed} {holdings}
              </Typography>
            </ButtonBase>
          )}
        </Box>
      )}
      <NoLongerWorks
        works={left}
        isAuthenticated={isAuthenticated}
        viewedIds={viewedIds}
        onToggleViewed={(treasureId) => (viewedIds.has(treasureId) ? unmarkViewed(treasureId) : markViewed({ treasureId, experienceId }))}
        toggleDisabled={visitWritePending}
        onHeightChange={onHeightChange}
      />
    </Box>
  );
}
