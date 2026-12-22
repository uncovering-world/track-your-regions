/**
 * A place's name where it is shown as a title: in Famous people's places the
 * person in bold and what they did there after them in an ordinary weight,
 * "**Ada Lovelace**: lived here" (ADR-0289). Any other name is itself, in the
 * weight of the text it stands in, so every surface draws a place's name with
 * this and none asks which kind it is in. The words are the name's own
 * (`titleParts`), so a screen reader, a search and a tooltip read the same.
 *
 * Inside a sentence a card writes, a name is bold whole, and a title made of
 * lives is worded as a phrase (`docs/tech/interface-writing.md` § 14):
 * `SentenceWithPlaces`, `NamedPlace` and `PlaceLink` draw it there.
 */

import type { ElementType, ReactNode } from 'react';
import { Typography, type TypographyProps } from '@mui/material';
import { placeInSentence, titleParts } from '@tyr/shared/commemorates';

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

/** A place's name inside a sentence, in bold: "**Pergamon Museum**", "**the place where Ada Lovelace lived**". */
export function NamedPlace({ name, at }: { name: string; at?: 'start' | 'within' }) {
  return <strong>{placeInSentence(name, at)}</strong>;
}

/**
 * A sentence that is also a control's label, so it is written once as text,
 * with the places it names in bold: "Is **the place where Ada Lovelace lived**
 * in Westminster, or in Camden?". `names` are in the sentence's order; one it does not say is passed over.
 */
export function SentenceWithPlaces({ sentence, names }: { sentence: string; names: readonly string[] }) {
  const parts: ReactNode[] = [];
  let rest = sentence;
  for (const name of names) {
    const said = placeInSentence(name);
    const at = rest.indexOf(said);
    if (at < 0) continue;
    parts.push(rest.slice(0, at), <strong key={parts.length}>{said}</strong>);
    rest = rest.slice(at + said.length);
  }
  return <>{parts}{rest}</>;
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
