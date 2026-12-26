/**
 * A picture enlarged, with its full credit under it (ADR-0182), or two of them
 * side by side where the question is which of the two.
 *
 * A thumbnail answers "is there a picture"; the question a curator actually has
 * is "is this the building I think it is", which needs a size no row has room
 * for. This is where the picture is looked at, so it is the surface the whole
 * credit is drawn on (`ImageCreditLine surface="full"`). The larger copy is
 * asked at 960, a width Wikimedia's CDN already holds, so opening it costs a
 * cached fetch rather than the full file.
 *
 * A dialog: Escape closes it and focus returns to the thumbnail that opened it.
 * The failure is held as *which address* failed, since one dialog may be handed
 * another picture; the credit goes with a picture that did not arrive, and the
 * dialog says so rather than leaving an empty white box under the name.
 */

import { useState, type ReactNode } from 'react';
import { Box, ButtonBase, Dialog, DialogContent, DialogTitle, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import type { ImageCredit } from '../../api/experiences';
import { extractImageUrl, toThumbnailUrl } from '../../utils/imageUrl';
import { ImageCreditLine } from './ImageCreditLine';

/** The width the enlargement asks for: one of the sizes Wikimedia's CDN holds. */
export const LIGHTBOX_WIDTH = 960;
/** The width a picture of a pair is asked at once it stands alone: the next size the CDN holds. */
const ALONE_WIDTH = 1280;

/** How tall the two pictures of a pair may stand, with their credits and the title still on the screen. */
const PAIR_HEIGHT = '65vh';
/** The width a dialog leaves its content on a wide screen: MUI's `lg`, or the window, less margins and padding. */
const ROOM = 'min(1152px, calc(100vw - 112px))';

/** The stored address as the enlargement draws it, or an empty string where the product may not draw it. */
function largeSrc(imageUrl: string | null | undefined, width = LIGHTBOX_WIDTH): string {
  const image = extractImageUrl(imageUrl ?? null);
  return image ? toThumbnailUrl(image, width) : '';
}

/** The picture with its credit, or a line in its place where it did not load. `press` makes the picture a button. */
function LargePicture({ src, alt, credit, maxHeight, onRatio, press }: {
  src: string;
  alt: string;
  credit?: ImageCredit | null;
  /** Keeps the whole picture on the screen: a tall one is drawn narrower, never cut. Without it a tall one scrolls. */
  maxHeight?: string | Record<string, string>;
  /** Told the picture's width over its height once it has loaded. */
  onRatio?: (ratio: number) => void;
  press?: { label: string; zoom: 'in' | 'out'; onPress: () => void };
}) {
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const failed = !src || failedFor === src;
  const picture = failed ? (
    <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
      This picture could not be loaded. Its source may no longer be serving it.
    </Typography>
  ) : (
    <Box
      component="img"
      // Keyed on the address: another picture mounts a fresh <img>, which
      // shows nothing until it decodes, where a reused one keeps drawing
      // the last picture meanwhile (#844).
      key={src}
      src={src}
      alt={alt}
      sx={{ width: '100%', height: 'auto', display: 'block', ...(maxHeight && { maxHeight, objectFit: 'contain', objectPosition: 'left top' }) }}
      onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => { if (naturalHeight) onRatio?.(naturalWidth / naturalHeight); }}
      onError={() => setFailedFor(src)}
    />
  );
  return (
    <>
      {/* A picture that failed has nothing to enlarge, and still leads back to its pair. */}
      {press && !(failed && press.zoom === 'in') ? (
        <ButtonBase aria-label={press.label} onClick={press.onPress} sx={{ display: 'block', width: '100%', cursor: `zoom-${press.zoom}` }}>
          {picture}
        </ButtonBase>
      ) : picture}
      {!failed && <ImageCreditLine credit={credit} surface="full" />}
    </>
  );
}

export function PictureLightbox({ open, onClose, imageUrl, title, credit }: {
  open: boolean;
  onClose: () => void;
  /** The picture as stored (`image_url`), sized here. */
  imageUrl: string | null | undefined;
  /** What the picture is of, as the dialog's title and the picture's alt text. */
  title: string;
  credit?: ImageCredit | null;
}) {
  const src = largeSrc(imageUrl);
  if (!src) return null;
  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" onClick={(event) => event.stopPropagation()}>
      <DialogTitle sx={{ pb: 1 }}>{title}</DialogTitle>
      <DialogContent sx={{ pt: 0 }}>
        <LargePicture src={src} alt={title} credit={credit} />
      </DialogContent>
    </Dialog>
  );
}

/** One picture of a choice: what it is called there, and what stands under it besides its credit. */
export interface ChoicePicture {
  /** The word of its column on the card: *Now* or *Proposed*. */
  label: string;
  /** What the picture is, for a reader who cannot see it. */
  alt: string;
  imageUrl: string;
  credit?: ImageCredit | null;
  /** The way to its file. */
  file?: ReactNode;
}

/**
 * The pictures a review card's row is about: the one readers see and the one
 * proposed, together, since the row asks which of the two (#1776). The two are
 * drawn at one height, each as wide as its own proportions make it: nothing is
 * cut, and what stands under them stands on one line. A press on one shows it
 * alone and larger, a second press brings the pair back; on a narrow screen the
 * pair stacks. A row with one picture shows that one.
 */
export function PictureChoiceLightbox({ open, onClose, title, pictures }: {
  open: boolean;
  onClose: () => void;
  title: string;
  pictures: readonly ChoicePicture[];
}) {
  const [alone, setAlone] = useState<number | null>(null);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const pair = pictures.length > 1;
  const shown = pair && alone !== null ? pictures.slice(alone, alone + 1) : pictures;
  // Square until it has loaded.
  const ratioOf = (picture: ChoicePicture) => ratios[picture.imageUrl] ?? 1;
  // Widths shared out by proportion make the heights equal; the row's own width keeps that height on the screen.
  const across = shown.reduce((sum, picture) => sum + ratioOf(picture), 0);
  const gaps = (shown.length - 1) * 16;
  const rowWidth = alone === null ? `min(${ROOM}, calc(${PAIR_HEIGHT} * ${across.toFixed(3)} + ${gaps}px))` : ROOM;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      // The next opening starts from the pair again.
      slotProps={{ transition: { onExited: () => setAlone(null) } }}
      maxWidth="lg"
      onClick={(event) => event.stopPropagation()}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pr: 2 }}>
        {/* A title is not to shrink by default, which pushed the button off a phone's screen. */}
        <DialogTitle sx={{ pb: 1, flex: '1 1 auto', minWidth: 0 }}>{alone === null ? title : shown[0].alt}</DialogTitle>
        <IconButton aria-label="Close" onClick={onClose} size="small"><CloseIcon /></IconButton>
      </Box>
      <DialogContent sx={{ pt: 0 }}>
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 2, width: { xs: 'auto', md: rowWidth } }}>
          {shown.map(({ label, alt, imageUrl, credit, file }, index) => (
            <Box key={label} component="section" aria-label={label} sx={{ minWidth: 0, flex: { md: `${ratioOf(shown[index]) / across} 1 0` } }}>
              {/* One picture is named by the title already. */}
              {shown.length > 1 && <Typography variant="subtitle2" component="h3" sx={{ mb: 0.5 }}>{label}</Typography>}
              <LargePicture
                src={largeSrc(imageUrl, pair && alone !== null ? ALONE_WIDTH : LIGHTBOX_WIDTH)}
                alt={alt}
                credit={credit}
                // On a wide screen the row's width already keeps the height.
                maxHeight={alone === null ? { xs: '70vh', md: 'none' } : undefined}
                onRatio={(ratio) => setRatios(known => ({ ...known, [imageUrl]: ratio }))}
                press={pair ? {
                  label: alone === null ? `Show alone: ${alt}` : 'Show both pictures',
                  zoom: alone === null ? 'in' : 'out',
                  onPress: () => setAlone(alone === null ? pictures.findIndex(picture => picture.label === label) : null),
                } : undefined}
              />
              {file}
            </Box>
          ))}
        </Box>
      </DialogContent>
    </Dialog>
  );
}
