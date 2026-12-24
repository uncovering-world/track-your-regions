/**
 * When a place joined the World Heritage List, on its card for a visitor: a
 * site's inscription, "Inscribed: 2015", and a part's joining (#3560), "Joined
 * the World Heritage List in 2024, after the site" on Gracehill and "in 2015,
 * with the site" on Christiansfeld. A place listed both by itself and as a part
 * of another site says its own inscription: Bourges Cathedral's 1992, before
 * the Routes of Santiago de Compostela in France held it. Nothing is drawn
 * where the year is not known.
 */

import { Typography } from '@mui/material';
import type { ExperienceDetail } from '../../api/experiences';

/** What the line reads: a place's card, or a part's pin, which holds no inscription of its own. */
type Joined = Pick<ExperienceDetail, 'joined_list'> & Partial<Pick<ExperienceDetail, 'date_inscribed'>>;

function inscribedWords({ date_inscribed: inscribed, joined_list: joined }: Joined): string | null {
  if (inscribed != null) return `Inscribed: ${inscribed}`;
  return joined && `Joined the World Heritage List in ${joined.year}, ${joined.with_site ? 'with' : 'after'} the site`;
}

export function InscribedLine({ details, mb = 1.5 }: {
  details: Joined | undefined;
  mb?: number;
}) {
  const words = details && inscribedWords(details);
  if (!words) return null;
  return <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb }}>{words}</Typography>;
}
