/**
 * What lies within what, on a place's card (#2125): the place it stands in
 * and the places that stand in it, derived from where they are drawn
 * (`lies_within`, `holds_within`). The Alexander Column "Stands on Palace
 * Square"; Palace Square lists "On the square: Alexander Column"; Museum
 * Island lists "Within it: Altes Museum, …". A place within several
 * names the smallest, which is the one a traveller would say: the column
 * stands on the square, which is in the Historic Centre of Saint Petersburg.
 * A place within another is no part of it and counts in no "k of N".
 * The curator's no to the line shows only where the read says the caller may
 * give it, a scope over both places (`may_refuse`, #2842).
 */

import { Typography } from '@mui/material';
import { Fragment } from 'react';
import type { ExperienceDetail } from '../../api/experiences';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from './ChunkBoundary';
import { PlaceLink } from './PlaceLink';
import { NamedPlace } from './PlaceTitle';

// A curator's no to the line, loaded only where the caller may give it (#2125, #2842), behind the
// boundary that offers a reload when a deployment has replaced its file.
const NotWithinButton = lazyChunk(() => import('./NotWithinButton'));

type Details = Pick<ExperienceDetail, 'id' | 'lies_within' | 'holds_within' | 'square'>;

export function LiesWithinLines({ details, mb = 1.5 }: { details: Details | undefined; mb?: number }) {
  if (!details) return null;
  const outer = details.lies_within[0];
  const inner = details.holds_within;
  return (
    <>
      {outer && (
        <Typography variant="body2" sx={{ mb }}>
          {outer.square ? 'Stands on' : 'Within'} <PlaceLink place={outer} />
        </Typography>
      )}
      {outer?.may_refuse && (
        <ChunkBoundary>
          <NotWithinButton placeId={details.id} outer={outer} />
        </ChunkBoundary>
      )}
      {inner.length > 0 && (
        <Typography variant="body2" sx={{ mb }}>
          {details.square ? 'On the square:' : 'Within it:'}{' '}
          {inner.map((place, index) => (
            <Fragment key={place.id}>
              {index > 0 && ', '}
              <PlaceLink place={place} />
            </Fragment>
          ))}
        </Typography>
      )}
    </>
  );
}

/**
 * Beside a place's own tick, when the traveller has been there only through a
 * place within it (#2125): Palace Square after a tick on the Alexander Column.
 * The place reads visited on the map and in every list; its own tick is still
 * there to give.
 */
export function CountedFromCaption({ name }: { name: string }) {
  return (
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
      Counted from your visit to <NamedPlace name={name} />
    </Typography>
  );
}
