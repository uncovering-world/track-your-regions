/**
 * A place's name where it is shown as a title: in Famous people's places the
 * person in bold and what they did there after them in an ordinary weight,
 * "**Ada Lovelace**: lived here" (ADR-0289). Any other name is itself, in the
 * weight of the text it stands in, so every surface draws a place's name with
 * this and none asks which kind it is in. The words are the name's own
 * (`titleParts`), so a screen reader, a search and a tooltip read the same.
 *
 * Inside a sentence a card writes, a name is bold whole
 * (`docs/tech/interface-writing.md` § 14), and this is not used there.
 */

import type { ElementType } from 'react';
import { Typography, type TypographyProps } from '@mui/material';
import { titleParts } from '@tyr/shared/commemorates';

export function PlaceTitle({ name }: { name: string }) {
  const parts = titleParts(name);
  if (parts === null) return <>{name}</>;
  // Plain elements with a style of their own: a region's list draws hundreds of these.
  return (
    <>
      {parts.map(({ text, person }, index) => (person
        ? <strong key={index} style={{ fontWeight: 700 }}>{text}</strong>
        : <span key={index} style={{ fontWeight: 400 }}>{text}</span>))}
    </>
  );
}

/** Two lines close together, cut at the end of the second, whatever the text round them does. */
export const TWO_LINES = {
  whiteSpace: 'normal', lineHeight: 1.3, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', overflowWrap: 'anywhere',
} as const;

/**
 * A place's name on a row that cuts one to a single line. A title that starts
 * with a person takes a second line, since what they did there comes last and
 * would be what is cut.
 */
export function PlaceTitleLine({ name, sx, ...typography }: Omit<TypographyProps, 'children' | 'noWrap'> & { name: string; component?: ElementType }) {
  const wraps = titleParts(name) !== null;
  return (
    <Typography
      {...typography}
      noWrap={!wraps}
      sx={[...(Array.isArray(sx) ? sx : [sx]), wraps && TWO_LINES]}
    >
      <PlaceTitle name={name} />
    </Typography>
  );
}
