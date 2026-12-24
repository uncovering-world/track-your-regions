/**
 * A famous person's portrait beside their written name (ADR-0313): over their
 * places in the region's list, and by their line on a place's card.
 *
 * A circle that holds their initials until the picture has arrived, and keeps
 * them where there is none or it did not load, so a list never shows a gap. The
 * picture is cut near its top, where a portrait has its face.
 *
 * It says nothing to a screen reader: the name stands beside it. Its credit is
 * for everybody, and is drawn only with the picture on screen
 * (`ImageCreditLine`). That © is a button, so the portrait never goes inside
 * another button.
 *
 * `onSettled` tells a form that previews an address whether its picture came:
 * a file nobody holds draws as the initials, which look like an answer.
 */

import { useState } from 'react';
import { Box } from '@mui/material';
import type { PersonPortrait as Portrait } from '../../api/experiences';
import { toThumbnailUrl } from '../../utils/imageUrl';
import { personInitials } from '../../utils/personInitials';
import { ImageCreditLine } from './ImageCreditLine';

/** The circle's side in pixels, for a row that keeps room for it. */
export const PORTRAIT_SIZE = 40;

/** The © on the circle's edge and half outside it, where it leaves the face alone. */
const CREDIT_CORNER = { position: 'absolute', right: -6, bottom: -6, width: 20, height: 20 } as const;

export function PersonPortrait({ name, portrait, onSettled }: {
  name: string;
  portrait: Portrait | undefined;
  /** Told once a picture has arrived, or has not loaded. */
  onSettled?: (whole: boolean) => void;
}) {
  // Which address arrived or failed, never that one did: a row is reused for another person.
  const [came, setCame] = useState<{ src: string; whole: boolean } | null>(null);
  const src = portrait ? toThumbnailUrl(portrait.image_url, 120) : '';
  const whole = came?.src === src ? came.whole : null;
  const settle = (arrived: boolean) => {
    setCame({ src, whole: arrived });
    onSettled?.(arrived);
  };
  return (
    <Box sx={{ position: 'relative', flexShrink: 0, width: PORTRAIT_SIZE, height: PORTRAIT_SIZE }}>
      <Box
        aria-hidden
        sx={{
          position: 'relative', width: 1, height: 1, borderRadius: '50%', overflow: 'hidden', bgcolor: 'background.shade200', color: 'text.secondary',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 600, lineHeight: 1, userSelect: 'none',
        }}
      >
        {whole !== true && personInitials(name)}
        {src && whole !== false && (
          <Box
            component="img"
            // Another person's picture is another element, so it never shows the last one meanwhile.
            key={src}
            src={src}
            alt=""
            loading="lazy"
            onLoad={() => settle(true)}
            onError={() => settle(false)}
            sx={{ position: 'absolute', inset: 0, width: 1, height: 1, objectFit: 'cover', objectPosition: '50% 15%' }}
          />
        )}
      </Box>
      {whole === true && <Box sx={CREDIT_CORNER}><ImageCreditLine credit={portrait?.image_credit} surface="badge" /></Box>}
    </Box>
  );
}
