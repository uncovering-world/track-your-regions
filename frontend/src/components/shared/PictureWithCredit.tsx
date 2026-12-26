/**
 * A picture and the credit it owes, drawn together or not at all.
 *
 * For a form that edits a picture by its address: the curator typing into the
 * Image URL box needs to see what the address draws, and the licence rule needs
 * the photographer named wherever the picture appears (ADR-0043) — the curator
 * screens included, since working on the catalogue rather than publishing it
 * does not change whose photograph it is. One component, so both dialogs draw
 * the picture and the credit together or not at all (#801).
 *
 * What it refuses is as much the point as what it draws. `toThumbnailUrl`
 * answers with an empty string for an address the product may not draw from —
 * a host outside the trusted list, a Commons *page* rather than a file — and
 * `src=""` is not "no picture": the browser resolves it against the page and
 * draws a broken frame. A picture that then fails to load takes its credit
 * with it, because a photographer named under an empty frame is a claim about
 * a person made where the thing that would justify it is not.
 *
 * The failure is held as *which address* failed, not that one did. A dialog
 * outlives many pictures — the curation dialog is mounted for as long as the
 * list is, and a new object reconciles into the same instance — so a flag would
 * carry one address's refusal onto the next and hide a picture that is there;
 * and a curator who retypes the address after a failure is asking again, which
 * a different key lets them do. The same finding as `CardHead`, same shape.
 */

import { useState } from 'react';
import { Box, ButtonBase } from '@mui/material';
import type { ImageCredit } from '../../api/experiences';
import { extractImageUrl, toThumbnailUrl } from '../../utils/imageUrl';
import { ImageCreditLine } from './ImageCreditLine';

interface PictureWithCreditProps {
  /** The address as the form holds it — a stored `image_url` or one being typed. Sized here, never handed to an `<img>` raw. */
  url: string;
  /**
   * Whose photograph it is. Pass the stored credit for the stored picture and
   * nothing for an address not yet saved: no credit exists for one until the
   * save resolves it, and a credit is never shown under somebody else's picture.
   */
  credit?: ImageCredit | null;
  /** What the picture is, for a reader who cannot see it. */
  alt: string;
  /** One of the widths Wikimedia's own CDN holds (120, 250, 330, 500, 960, 1280). */
  width?: number;
  /** Given, a press on the picture calls it: the caller opens the picture enlarged. */
  onEnlarge?: () => void;
}

export function PictureWithCredit({ url, credit, alt, width = 250, onEnlarge }: PictureWithCreditProps) {
  const [failedFor, setFailedFor] = useState<string | null>(null);
  // Normalised before it is sized, as every other read of a stored picture is
  // (`CardHead`, the search rows): `extractImageUrl` reads the legacy
  // JSON-encoded shape the column once held, so a picture readers see is not
  // a picture this preview refuses, and puts a stored `/images/…` path on the
  // API's origin rather than the page's — which `toThumbnailUrl` then answers
  // as no picture, the same photoless card the queue draws for such a row.
  const src = toThumbnailUrl(extractImageUrl(url) ?? '', width);
  if (!src || failedFor === src) return null;
  const picture = (
    <Box
      component="img"
      // Keyed on the address: another object mounts a fresh <img>, which shows
      // nothing until its own picture decodes, where a reused one keeps drawing
      // the last object's photograph meanwhile (#844).
      key={src}
      src={src}
      alt={alt}
      sx={{ display: 'block', maxWidth: 200, maxHeight: 120, borderRadius: 1, objectFit: 'cover' }}
      onError={() => setFailedFor(src)}
    />
  );
  return (
    <Box sx={{ mt: 1 }}>
      {onEnlarge ? (
        <ButtonBase
          aria-label={`Enlarge: ${alt}`}
          onClick={(event) => {
            // The row it stands in may answer a click of its own.
            event.stopPropagation();
            onEnlarge();
          }}
          sx={{ display: 'block', borderRadius: 1, cursor: 'zoom-in' }}
        >
          {picture}
        </ButtonBase>
      ) : picture}
      {/* Under the picture that is on screen and under nothing else: the early
          return above is what keeps this line off a frame that did not arrive. */}
      <ImageCreditLine credit={credit} surface="line" />
    </Box>
  );
}
