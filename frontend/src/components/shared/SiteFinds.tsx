import { Fragment, useState } from 'react';
import { Box, Button, ButtonBase, Typography } from '@mui/material';
import type { SiteFind } from '../../api/experiences';
import { madeWords } from './periodWords';
import { LazyPictureLightbox } from './LazyPictureLightbox';
import { mayDraw, PictureWall, WallTile } from './PictureWall';
import { PlaceLink } from './PlaceLink';

/** How many finds a site's page shows before asking. */
const FIRST_FINDS = 9;

/**
 * What was dug up at a site or taken from it, and where a traveller can see it
 * (#894, #2242).
 *
 * A traveller at Mycenae reads "Mask of Agamemnon — shown at the National
 * Archaeological Museum of Athens", with the museum a way there where the
 * reader's world view places it (`PlaceLink`). Both halves were in the
 * catalogue — a find's find spot from the museum door, the site row from the
 * site door — and nothing joined them until this list.
 *
 * One list, *From this site*, whichever way a find reached it: its own place
 * of discovery (the Mask of Agamemnon at Mycenae) or a link a curator
 * confirmed (the Dendera zodiac). The data cannot tell a find dug up from one
 * taken from a standing building: the Parthenon frieze reaches the Acropolis
 * by its place of discovery and was taken off the temple, so no heading may
 * say "dug up". A curator answers where a find comes from in the place's
 * curation dialog (`SiteFindQuestions`), never on this list.
 *
 * Shared by Map mode's page and Discover's panel, so one site is not described
 * two ways. Renders nothing for an empty list rather than an empty heading: a
 * site with no find above the finds' line says so by having nothing to list.
 */
export function SiteFinds({ finds }: { finds: SiteFind[] }) {
  const [showsAll, setShowsAll] = useState(false);
  if (finds.length === 0) return null;
  const ordered = [...finds.filter(find => mayDraw(find.image_url)), ...finds.filter(find => !mayDraw(find.image_url))];
  const shown = showsAll ? ordered : ordered.slice(0, FIRST_FINDS);
  return (
    <Box component="section" aria-label="From this site" sx={{ mt: 3, mb: 2 }}>
      <Typography variant="h6" component="h3" sx={{ mb: 1.5 }}>{`From this site (${finds.length})`}</Typography>
      <PictureWall works={shown.filter(find => mayDraw(find.image_url))}>{(find, height) => <FindTile find={find} height={height} />}</PictureWall>
      {shown.filter(find => !mayDraw(find.image_url)).map(find => (
        <Box key={find.id} sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }}><Name>{find.name}</Name><FindLines find={find} /></Box>
      ))}
      {!showsAll && finds.length > FIRST_FINDS && (
        <Button variant="outlined" color="inherit" fullWidth sx={{ mt: 2 }} onClick={() => setShowsAll(true)}>{`Show all ${finds.length} finds`}</Button>
      )}
    </Box>
  );
}

/** A find by its picture, which opens large with the whole credit. */
function FindTile({ find, height }: { find: SiteFind; height: number }) {
  const [open, setOpen] = useState(false);
  return (
    <WallTile work={find} height={height} credit={find.image_credit} onOpen={() => setOpen(true)}>
      <ButtonBase onClick={() => setOpen(true)} sx={{ display: 'block', textAlign: 'left', font: 'inherit', borderRadius: 1 }}><Name>{find.name}</Name></ButtonBase>
      <FindLines find={find} />
      <LazyPictureLightbox open={open} onClose={() => setOpen(false)} imageUrl={find.image_url} title={find.name} credit={find.image_credit} />
    </WallTile>
  );
}

const Name = ({ children }: { children: string }) => <Box sx={{ fontWeight: 600, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{children}</Box>;

/** What a find is and when it was made (`madeWords`), and every museum that shows it: the Parthenon Frieze is in London and in Athens. */
function FindLines({ find }: { find: SiteFind }) {
  return (
    <Typography variant="caption" color="text.secondary" component="div" sx={{ lineHeight: 1.35 }}>
      <Box>{[find.treasure_type, madeWords(find.made)].filter(Boolean).join(' · ')}</Box>
      <Box>
        shown at {find.shown_at.map((venue, index) => (
          <Fragment key={venue.id}>
            {index > 0 && (index === find.shown_at.length - 1 ? ' and ' : ', ')}
            <PlaceLink place={venue} />
          </Fragment>
        ))}
      </Box>
    </Typography>
  );
}
