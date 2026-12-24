/**
 * A place's subtitle: the one line under its name that says what the place is
 * (#1795), such as Wikidata's "museum in Saint Petersburg, Russia". Drawn
 * wherever the name heads the place — the list row, the Discover card, both
 * hover cards and the detail panel — on one line, cut with an ellipsis and
 * whole in its tooltip. A line that says who a famous person was takes a second
 * one, since when they were there comes last (#3363), and so does the line
 * under an address in the list by the person, where a place's own name comes
 * first (ADR-0312). Renders nothing for a place with none.
 */

import { Typography } from '@mui/material';
import { TWO_LINES } from './PlaceTitle';

interface PlaceSubtitleProps {
  subtitle: string | null | undefined;
  /** The line says who a person was (`subtitleOf`), or stands under an address: it may take two. */
  saysWho?: boolean;
}

export function PlaceSubtitle({ subtitle, saysWho = false }: PlaceSubtitleProps) {
  const line = subtitle?.trim();
  if (!line) return null;
  return (
    <Typography
      variant="caption"
      component="div"
      color="text.secondary"
      noWrap={!saysWho}
      title={line}
      sx={saysWho ? TWO_LINES : { display: 'block', lineHeight: 1.3 }}
    >
      {line}
    </Typography>
  );
}

/**
 * The description a place's opened card shows: its paragraph, unless it only
 * repeats the subtitle the card already shows under the name. A place with a
 * subtitle and no description shows the subtitle alone, under the name.
 */
export function descriptionBeyondSubtitle(
  place: { subtitle?: string | null; description?: string | null },
): string | null {
  const description = place.description?.trim();
  if (!description) return null;
  return description === place.subtitle?.trim() ? null : description;
}
