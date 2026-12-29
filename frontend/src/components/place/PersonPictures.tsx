/**
 * The two pictures at the top of the page of a place called by its famous person (#3836): their
 * portrait first, and beside it, smaller, the photo of the plaque or the house, which a press
 * opens large, since it is what a traveller looks for on the street.
 *
 * Both frames are there before their pictures: the portrait's is upright, as nearly all are and
 * as none says beforehand, and the photo's has the shape the catalogue holds. So what is read
 * under them does not move (#3718). Each has its own credit under it.
 */

import { useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import type { Experience } from '../../api/experiences';
import { cardImageUrl } from '../../utils/imagePreload';
import { toThumbnailUrl } from '../../utils/imageUrl';
import { pictureEdge } from '../../theme/pictureEdge';
import { ImageCreditLine } from '../shared/ImageCreditLine';
import { LazyPictureLightbox } from '../shared/LazyPictureLightbox';
import { portraitCaption, type PlacePerson } from '../shared/placePerson';

/** The portrait at its widest; the photo is at most two thirds of it. */
const PORTRAIT = 300;
const PHOTO = 200;
const IMAGE = { display: 'block', width: 1, height: 1, borderRadius: 1 } as const;

export function PersonPictures({ person, place, name, waits, onNoPortrait }: {
  person: PlacePerson; place: Experience; name: string;
  /** The photo's address is still being read. */
  waits: boolean;
  /** Told that the portrait did not load: the place is shown by its photo then. */
  onNoPortrait: () => void;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const url = cardImageUrl(place.image_url);
  const hasPhoto = url ? failedUrl !== url : waits && Boolean(place.has_picture);
  const caption = portraitCaption(person);
  return (
    <Box data-person-pictures="" sx={{ display: 'flex', alignItems: 'flex-start', gap: 2, mb: 2 }}>
      <Box component="figure" sx={{ m: 0, flex: '3 1 0', minWidth: 0, maxWidth: PORTRAIT }}>
        <Box sx={{ aspectRatio: '4 / 5', borderRadius: 1, bgcolor: 'action.hover' }}>
          <Box component="img" src={toThumbnailUrl(person.portrait.image_url, 500)} alt={`Portrait of ${person.name}`}
            onError={onNoPortrait} sx={[IMAGE, { objectFit: 'cover', objectPosition: '50% 15%' }, pictureEdge]} />
        </Box>
        <Box component="figcaption" sx={{ mt: 0.5 }}>
          {caption && <Typography variant="caption" color="text.secondary" component="div" sx={{ lineHeight: 1.3 }}>{caption}</Typography>}
          <ImageCreditLine credit={person.portrait.image_credit} surface="line" />
        </Box>
      </Box>
      {hasPhoto && (
        <Box component="figure" sx={{ m: 0, flex: '2 1 0', minWidth: 0, maxWidth: PHOTO }}>
          <Box sx={{ aspectRatio: Math.max(place.image_shape ?? 4 / 3, 1 / 2), borderRadius: 1, bgcolor: 'action.hover' }}>
            {url && (
              <ButtonBase aria-label="Enlarge the photo of the place" onClick={() => setOpen(true)} sx={{ width: 1, height: 1, borderRadius: 1 }}>
                <Box component="img" src={url} alt={name} onError={() => setFailedUrl(url)} sx={[IMAGE, { objectFit: 'contain' }, pictureEdge]} />
              </ButtonBase>
            )}
          </Box>
          <Box component="figcaption" sx={{ mt: 0.5, typography: 'caption', minHeight: '1lh' }}>
            <ImageCreditLine credit={place.image_credit} surface="line" />
          </Box>
          <LazyPictureLightbox open={open} onClose={() => setOpen(false)} imageUrl={place.image_url ?? null} title={name} credit={place.image_credit} />
        </Box>
      )}
    </Box>
  );
}
