/**
 * Where a moved place stood before (#3044, ADR-0217 decision 11, mock V1): a
 * line under the card's dates line, "Stood 7 km north of here until 2010.",
 * for the Arch of Neutrality, measured from the pin the card shows. A
 * signed-in traveller in Map mode also reads "See it in 2009", which sets the
 * lists to the last year the place stood there all year and shows it at its
 * old site. The year comes
 * from the place's own dates, never from a trip. While the lists are read as
 * of a year the place stood at its old site, the card's pin is that site, and
 * the line says "Moved 7 km south in 2010." with "See it today".
 *
 * One line a site, the latest first, at most three. A past position always
 * ends on a known date (`positionsFault`), so every site has an end to name.
 */

import { Link, Typography } from '@mui/material';
import { periodOf } from '@tyr/shared/lifetime';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import type { ExperienceDetail } from '../../api/experiences';
import { useAuth } from '../../hooks/useAuth';
import { offsetWords } from '../../utils/siteOffset';
import { untilWords, whenWords } from './noLongerWords';
import { showYear, usePastYear } from './pastYear';

type Sited = ExperienceDetail['time']['sited'][number];

const SITES_SHOWN = 3;

const yearDays = (year: number) => periodOf({ year, month: null, day: null, span: null, circa: false });

/**
 * Whether a read as of `year` draws the place at `site`, by the rule the past
 * reads apply (`coversSql` in `backend/src/db/pastPositions.ts`): the site's
 * start is surely on or before the year's first day, and its end surely on or
 * after its last. "Until the 1960s" covers no year of the 1960s.
 */
export function standsThereIn(site: Sited, year: number): boolean {
  const { from, until } = site.period;
  if (!until) return false;
  const days = yearDays(year);
  return periodOf(until).first >= days.last && (!from || periodOf(from).last <= days.first);
}

/**
 * The last year a site is shown in, the place standing there all of it; null
 * where there is none, or where it is before the first year a list is read as
 * of (`FIRST_VISIT_YEAR`): the line still says where the place stood.
 */
export function seenInYear(site: Sited): number | null {
  const { until, from } = site.period;
  if (!until) return null;
  const earliest = Math.max(FIRST_VISIT_YEAR, from ? from.year : until.year - 2000);
  for (let year = until.year; year >= earliest; year -= 1) {
    if (standsThereIn(site, year)) return year;
  }
  return null;
}

/** The years the card offers, one a site where there is one: what Map mode reads ahead (`useSeeInYear`). */
export function seenYears(details: Pick<ExperienceDetail, 'time'> | undefined): number[] {
  return (details?.time.sited ?? []).slice(-SITES_SHOWN).map(seenInYear).filter((year): year is number => year !== null);
}

interface PastSitesLineProps {
  /** The place as its own read answers it, or undefined while that read is on its way. */
  details: Pick<ExperienceDetail, 'time' | 'pin'> | undefined;
  /** Set the lists' year, null for today, and show the place there; by default only the year is set. */
  onSeeIn?: (year: number | null) => void;
  /**
   * Whether the lists as of a year show the place at its old site, or, for
   * null, today's lists show it where it stands. By default
   * none is offered: only a surface that reads the year's list ahead and flies
   * to the place there (Map mode's `useSeeInYear`) can keep the card open.
   */
  canSeeIn?: (year: number | null) => boolean;
}

export function PastSitesLine({ details, onSeeIn = showYear, canSeeIn = () => false }: PastSitesLineProps) {
  const { isAuthenticated } = useAuth();
  const year = usePastYear();
  const pin = details?.pin;
  const sites = details?.time.sited ?? [];
  if (!pin || sites.length === 0) return null;
  const at = (site: Sited) => [site.at.longitude, site.at.latitude] as const;
  const link = (label: string, to: number | null) => (isAuthenticated
    ? <> <Link component="button" variant="caption" onClick={() => onSeeIn(to)} sx={{ verticalAlign: 'baseline' }}>{label}</Link></>
    : null);

  const thereAt = year === null ? -1 : sites.findIndex(site => standsThereIn(site, year));
  const there = sites[thereAt];
  if (there?.period.until) {
    // It moved to the next site it stood at, and to today's only after the last.
    const next = sites[thereAt + 1];
    return (
      <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1.5, mt: 0 }}>
        Moved {offsetWords(at(there), next ? at(next) : pin)} {whenWords(there.period.until)}.{canSeeIn(null) && link('See it today', null)}
      </Typography>
    );
  }
  return (
    <>
      {[...sites].reverse().slice(0, SITES_SHOWN).flatMap(site => {
        const { until } = site.period;
        if (!until) return [];
        const seen = seenInYear(site);
        return [(
          <Typography
            key={`${site.at.longitude},${site.at.latitude},${until.year}`}
            variant="caption" color="text.secondary" component="p" sx={{ mb: 1.5, mt: 0 }}
          >
            Stood {offsetWords(pin, at(site))} of here {untilWords(until)}.
            {seen !== null && canSeeIn(seen) && link(`See it in ${seen}`, seen)}
          </Typography>
        )];
      })}
    </>
  );
}
