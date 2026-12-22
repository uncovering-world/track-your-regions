/**
 * The near-places card's places, every one alike (#2829): one row each, with
 * its picture and credit, its name, what it is, its Wikidata item and whether
 * that item is its own, and how far it stands from the nearest other place of
 * the group. Dzordzor's chapel claims Q2561858 as its own, and its site's two
 * list lines carry it: the table says so, row by row. Open where the group is
 * a few places, folded past `READ_WHOLE` with the count in its title; and the
 * places on one map, behind a link, as every pin of the review page is, with
 * their sites' other places around them.
 */

import { useState, type ReactNode } from 'react';
import { Box, Link, Typography } from '@mui/material';
import { distanceLabel } from '../../utils/moveDescription';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { DenseThumbnail } from '../shared/DenseThumbnail';
import { PointPreviewDialog } from '../shared/PointPreviewDialog';
import type { MapPin } from '../shared/PointPreviewPins';
import { PlaceTitle } from '../shared/PlaceTitle';
import { CuratePlaceButton } from './CuratePlaceButton';
import { ReadFold, type ReadRow } from './ReadFold';
import { worldHeritagePartsHref } from './SourceId';
import type { GroupPlace, MergeGroup } from './mergeGroup';

/** Up to this many places the table is drawn open; a larger group folds it, its count in the title. */
export const READ_WHOLE = 6;

/**
 * What a place is, in words: the kinds it is in, then, for a part, its line
 * on its site's list with the site ("World Heritage list line 1262-007 of
 * Armenian Monastic Ensembles of Iran") or the whole it is a part of.
 */
export function whatItIs(place: GroupPlace): string {
  const whole = place.partOf;
  const part = whole && (whole.ref ? `World Heritage list line ${whole.ref} of ${whole.name}` : `Part of ${whole.name}`);
  const said = [place.kinds.join(', '), part].filter(Boolean).join(', ');
  return said || 'In no kind';
}

/**
 * What a place is, as its row shows it (#3263): `whatItIs`, with a list
 * line linked to its site's table of parts on the World Heritage list
 * (`worldHeritagePartsHref`), so a component carries a source to check as the
 * Wikidata item does on another row: Pinnacle Point Site Complex is line
 * 1723-002 of the Pleistocene Occupation Sites of South Africa.
 */
function WhatItIsCell({ place }: { place: GroupPlace }) {
  const whole = place.partOf;
  const href = whole?.ref ? safeHref(worldHeritagePartsHref(whole.ref)) : null;
  if (!whole?.ref || !href) return <>{whatItIs(place)}</>;
  const kinds = place.kinds.join(', ');
  return (
    <>
      {kinds && `${kinds}, `}World Heritage list line{' '}
      <Link href={href} target="_blank" rel="noopener noreferrer">{whole.ref} ↗</Link> of {whole.name}
    </>
  );
}

/** The place's Wikidata item, linked, with whether it is the place's own or only carried. */
function ItemCell({ place }: { place: GroupPlace }) {
  if (!place.wikidataItem) return <>None</>;
  const about = [place.wikidataLabel, place.wikidataDescription].filter(Boolean).join(', ');
  return (
    <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
      <Link href={wikidataItemUrl(place.wikidataItem) ?? undefined} target="_blank" rel="noopener noreferrer" title={about || undefined}>
        {place.wikidataItem}
      </Link>
      {place.itemClaimed ? ', its own' : ', carried'}
    </Box>
  );
}

function rowOf(place: GroupPlace): ReadRow {
  return {
    // The picture's credit is the badge on it; the room is kept so the rows line up.
    label: <DenseThumbnail imageUrl={place.imageUrl} title={place.name} credit={place.imageCredit} width={56} height={42} reserve />,
    cells: [
      <Box key="name" sx={{ minWidth: 140 }}>
        <Typography component="span" sx={{ fontSize: 14, fontWeight: 500 }}><PlaceTitle name={place.name} /></Typography>{' '}
        <CuratePlaceButton placeId={place.id} name={place.name} />
      </Box>,
      <WhatItIsCell key="what" place={place} />,
      <ItemCell key="item" place={place} />,
      place.nearestM === null ? '—' : distanceLabel(place.nearestM),
    ],
  };
}

/** The table of the group's places, one row each, alike. */
export function GroupPlacesTable({ group, footer }: { group: MergeGroup; footer?: ReactNode }) {
  const many = group.places.length > READ_WHOLE;
  return (
    <ReadFold
      title={many ? `What each place is (${group.places.length})` : 'What each place is'}
      openAtFirst={!many}
      field=""
      columns={['Place', 'What it is', 'Wikidata', 'Nearest other']}
      rows={group.places.map(rowOf)}
      footer={footer}
    />
  );
}

/**
 * "Show the 3 places on the map": every place with a pin, each labelled by its
 * name, framed together; and around them, grey and unframed, the other places
 * of each site a place of the group is a component of (#3264), as the
 * component-items card's map draws its site's.
 */
export function GroupOnMap({ group, head }: { group: MergeGroup; head: string }) {
  const [open, setOpen] = useState(false);
  const pins: MapPin[] = group.places.flatMap(place => (place.latitude === null || place.longitude === null ? [] : [{
    latitude: place.latitude, longitude: place.longitude, label: place.name, detail: whatItIs(place),
  }]));
  if (pins.length === 0) return null;
  return (
    <>
      <Link component="button" type="button" variant="body2" underline="hover" onClick={() => setOpen(true)} sx={{ mt: 0.5 }}>
        {pins.length === 1 ? 'Show where it stands' : `Show the ${pins.length} places on the map`}
      </Link>
      <PointPreviewDialog
        open={open}
        onClose={() => setOpen(false)}
        name={head}
        latitude={pins[0].latitude}
        longitude={pins[0].longitude}
        pins={pins}
        // Each place's outline where it has one (#2205).
        placesOf={group.places.map(place => place.id)}
        sitePlaces={group.wholes.map(whole => whole.otherPlaces)}
      />
    </>
  );
}
