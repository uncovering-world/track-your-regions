/**
 * Whose work an outline is, as its credit says it (ADR-0059 decision 3,
 * ADR-0354 decision 4): OpenStreetMap's words, linked to its licence; or, for
 * an outline a curator took from Wikimedia Commons, the map file, whose page
 * names who drew it, and the licence the file states. A Commons outline never
 * carries OpenStreetMap's credit.
 */

import { Link } from '@mui/material';
import { commonsDataPage, outlineLicence, type CommonsOutline } from '@tyr/shared/outlineCredits';
import type { ExperienceDetail } from '../../api/experiences';
import { OsmCreditLink } from './OsmCreditLink';

/** The Commons file an outline is from, or null for OpenStreetMap's. */
export function commonsOf(outline: ExperienceDetail['outline'] | undefined): CommonsOutline | null {
  const file = outline?.origin === 'commons' ? outline.objects[0] : undefined;
  return outline && file && outline.licence ? { file, licence: outline.licence } : null;
}

export function OutlineCredit({ commons }: { commons: CommonsOutline | null | undefined }) {
  if (!commons) return <OsmCreditLink />;
  const licence = outlineLicence(commons.licence);
  const away = { target: '_blank', rel: 'noopener noreferrer', color: 'inherit', underline: 'hover' } as const;
  return (
    <>
      {'Wikimedia Commons, '}
      <Link href={commonsDataPage(commons.file)} {...away}>{commons.file}</Link>
      {', '}
      {licence ? <Link href={licence.page} {...away}>{licence.label}</Link> : commons.licence}
    </>
  );
}
