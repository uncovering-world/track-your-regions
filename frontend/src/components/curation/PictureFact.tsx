/**
 * A picture row's value on a review card: the picture as readers would see it, whose
 * photograph it is, and the file it is — rather than the address as a string.
 *
 * A picture row that is two Commons URLs, one per column, leaves the curator to
 * open each in a tab to learn what the card is asking (#801) — on the 86 cards
 * run 93 filed about a public-art row's picture, that is the whole question. A
 * press opens both sides large, side by side (`PictureChoiceLightbox`, #1776):
 * whether a detail of the temple's front may stand for all of Uruk is seen only
 * with the view it would replace beside it. This draws whichever side it is handed,
 * through the same component the
 * curator dialogs preview with, so a picture that cannot be drawn — an address the
 * product may not draw from, a file that fails to load — shows no frame and no
 * credit rather than a broken one.
 *
 * The file's name is the link text, and the address is where it goes: a person
 * calls the file *Dona i Ocell.JPG*, and the 90-character address it is served
 * under is what the `Special:FilePath` link already carries. Not a bare
 * `ExternalLink` from the vocabulary: that module renders this component, and a
 * link component imported back from it would close a cycle `lint:circular` refuses.
 */

import { useState } from 'react';
import { Box, Link, Typography } from '@mui/material';
import type { ImageCredit } from '../../api/experiences';
import { PictureChoiceLightbox, type ChoicePicture } from '../shared/PictureLightbox';
import { PictureWithCredit } from '../shared/PictureWithCredit';
import { safeHref } from '../../utils/safeHref';
import { PictureClassMark } from './PictureClassMark';

/**
 * The last segment of a Commons address, as the file is named: `Special:FilePath/Dona%20i%20Ocell.JPG`
 * → *Dona i Ocell.JPG*. The whole address where there is no segment to name, or where
 * it does not decode — a curator can still read it, and the link still goes there.
 */
export function fileNameOf(url: string): string {
  try {
    const name = new URL(url).pathname.split('/').filter(Boolean).pop();
    return name ? decodeURIComponent(name) : url;
  } catch {
    return url;
  }
}

/** The file's name as the way to its page; the address as text where it is no link. */
function FileLink({ url }: { url: string }) {
  const href = safeHref(url);
  return (
    <Typography variant="caption" component="div" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>
      {href
        ? <Link href={href} target="_blank" rel="noopener noreferrer nofollow" underline="hover">{fileNameOf(url)}</Link>
        : url}
    </Typography>
  );
}

type Side = 'before' | 'after';

/** One side's picture, and whose photograph it is. */
interface SidePicture { url: string; credit: ImageCredit | null }

const ALT: Record<Side, string> = { before: 'Current picture', after: 'Proposed picture' };

/** The columns of a place's own rows (`FieldRows`). */
const COLUMNS: Record<Side, string> = { before: 'Now', after: 'Proposed' };

export function PictureFact({ url, credit, side, other = null, experienceId, columns = COLUMNS }: SidePicture & {
  side: Side;
  /** The row's other picture, which the enlargement shows beside this one; null where a picture only arrives or leaves. */
  other?: SidePicture | null;
  /** The place the card is about, which the class of each side's picture is asked for (#2192). */
  experienceId?: number;
  /** What the card calls its two columns, which the enlarged pictures stand under. */
  columns?: Record<Side, string>;
}) {
  const [open, setOpen] = useState(false);
  const choice = (of: Side, picture: SidePicture): ChoicePicture => ({
    label: columns[of], alt: ALT[of], imageUrl: picture.url, credit: picture.credit, file: <FileLink url={picture.url} />,
  });
  const mine = choice(side, { url, credit });
  const pictures = [mine];
  // In the order of the card's columns, whichever of the two was pressed.
  if (other && side === 'before') pictures.push(choice('after', other));
  if (other && side === 'after') pictures.unshift(choice('before', other));
  return (
    <Box>
      {/* No wider than the picture itself: the credit is one line, and a long one would widen
          the column until the row's answers stood past the table's edge. */}
      <Box sx={{ maxWidth: 200 }}>
        <PictureWithCredit url={url} credit={credit} alt={ALT[side]} onEnlarge={() => setOpen(true)} />
      </Box>
      {/* On both sides: a curator choosing between two pictures reads which is a map or a drawing (#2192).
          A row drawn with no place to ask about (a dialog's preview) carries no mark. */}
      {experienceId !== undefined && <PictureClassMark experienceId={experienceId} url={url} />}
      <FileLink url={url} />
      <PictureChoiceLightbox
        open={open}
        onClose={() => setOpen(false)}
        title={other ? 'Current and proposed picture' : ALT[side]}
        pictures={pictures}
      />
    </Box>
  );
}
