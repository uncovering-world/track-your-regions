/**
 * The two pictures of a famous person's place on the map's hover card (#3836): the person's
 * portrait and the photo of the plaque or the house, the main one wider (`PlacePerson.leads`).
 *
 * The row is as high before either has come as after both have, and neither waits for the other,
 * so the card keeps its size (#3757). A picture is cut to its frame, a portrait near its top, where
 * the face is; the second photo is shown whole, since a plaque cut at its sides cannot be recognised.
 */

import { Box, Typography } from '@mui/material';
import type { ImageCredit } from '../../api/experiences';
import { toThumbnailUrl } from '../../utils/imageUrl';
import { ImageCreditLine, needsCredit } from '../shared/ImageCreditLine';
import { portraitCaption, type PlacePerson } from '../shared/placePerson';

/** The row's height, whatever the pictures' own shapes. */
const HEIGHT = 172;
/** The narrower picture's part of the card's width: a plaque needs more of it than a face. */
const SECOND_PHOTO = '42%';
const SECOND_FACE = '32%';

/** One picture in its frame. */
function Framed({ src, alt, fit, from = 'center', width, onFail }: {
  src: string | null; alt: string; fit: 'cover' | 'contain'; from?: string; width?: string; onFail: () => void;
}) {
  return (
    <Box data-frame="" sx={{ flex: width ? `0 0 ${width}` : '1 1 0', minWidth: 0, height: 1, backgroundColor: 'action.hover' }}>
      {src && (
        <Box
          component="img"
          // Another place's picture is another element, so it never shows the last one meanwhile (#844).
          key={src}
          src={src}
          alt={alt}
          onError={onFail}
          sx={{ width: 1, height: 1, objectFit: fit, objectPosition: from, display: 'block' }}
        />
      )}
    </Box>
  );
}

export function HoverPictures({ person, photo, photoWaits, photoAlt, onPhotoFail, onPortraitFail }: {
  person: PlacePerson;
  /** The photo's address, null where there is none or it is on its way. */
  photo: string | null;
  photoWaits: boolean;
  photoAlt: string;
  onPhotoFail: () => void;
  onPortraitFail: () => void;
}) {
  const hasPhoto = photo !== null || photoWaits;
  const face = (
    <Framed key="face" src={toThumbnailUrl(person.portrait.image_url, 330)} alt={person.name} 
      fit={hasPhoto ? 'cover' : 'contain'} from="50% 15%" width={!person.leads && hasPhoto ? SECOND_FACE : undefined} onFail={onPortraitFail} />
  );
  const place = hasPhoto && <Framed key="place" src={photo} alt={photoAlt}
    fit={person.leads ? 'contain' : 'cover'} width={person.leads ? SECOND_PHOTO : undefined} onFail={onPhotoFail} />;
  return (
    <Box sx={{ display: 'flex', gap: '2px', height: HEIGHT }}>
      {person.leads ? [face, place] : [place, face]}
    </Box>
  );
}

/** Whose face it is, and whose work each picture is: two credits, so each says which it is of. */
export function HoverPicturesCredit({ person, photo, photoWaits, photoCredit }: {
  person: PlacePerson; photo: string | null; photoWaits: boolean; photoCredit: ImageCredit | null;
}) {
  const caption = portraitCaption(person);
  return (
    <>
      {caption && <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.3 }}>Portrait: {caption}</Typography>}
      <CreditOf what="Portrait" credit={person.portrait.image_credit} />
      {photo && <CreditOf what="Photo" credit={photoCredit} />}
      {/* The photo's line, also while it is on its way and where it needs no credit: the card stands
          on its foot, and a line that comes or goes would move its words. */}
      {(photoWaits || (photo && !needsCredit(photoCredit))) && <Typography aria-hidden data-credit-line="" variant="caption" sx={{ lineHeight: 1.3, mt: 0.5 }}>{'\u00a0'}</Typography>}
    </>
  );
}

/** One picture's credit, after the word for which of the two it is of. */
function CreditOf({ what, credit }: { what: string; credit: ImageCredit | null }) {
  if (!needsCredit(credit)) return null;
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5, minWidth: 0 }}>
      <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.3, flexShrink: 0 }}>{what}</Typography>
      <Box sx={{ minWidth: 0 }}><ImageCreditLine credit={credit} surface="line" /></Box>
    </Box>
  );
}
