/**
 * What a place's card owes OpenStreetMap (ADR-0059 decision 3), once: the
 * extent line, which carries the credit, where the place has an outline; the
 * credit alone where the place itself was read from an OpenStreetMap object, as
 * the marker of a famous person's life is (ADR-0277), where its address was
 * (ADR-0312), or where the map named it a dig or a ruin, as it does Cliff
 * Palace's node, and Archaeology's rule read that.
 *
 * A place is read from an object where a source knows it by one
 * (`node/12853567920`). What the map said of a Wikidata item's place is
 * `metadata.osm`'s `verdict`; a place the map was asked about and named nothing
 * of, or called a living town, owes nothing.
 */
import { Typography } from '@mui/material';
import { isOsmObject } from '@tyr/shared/identifiers';
import type { ExperienceDetail } from '../../api/experiences';
import { ExtentLine } from './ExtentLine';
import { OsmCreditLink } from './OsmCreditLink';

interface PlaceMapCreditProps {
  details: Pick<ExperienceDetail, 'address' | 'area_km2' | 'external_id' | 'kinds' | 'metadata'> | undefined;
}

/** Whether the map named the place a dig or a ruin, which is what the archaeology rule took from it. */
function namedARuinByTheMap(metadata: ExperienceDetail['metadata']): boolean {
  const osm = metadata?.osm;
  return typeof osm === 'object' && osm !== null && 'verdict' in osm && osm.verdict === 'ruin';
}

/** Whether a source knows the place by an OpenStreetMap object: any record it is offered by, or its first one, which a curator may open before it is offered. */
const readFromAnObject = (details: Pick<ExperienceDetail, 'external_id' | 'kinds'>): boolean =>
  [details.external_id, ...details.kinds.map(kind => kind.external_id)].some(isOsmObject);

export function PlaceMapCredit({ details }: PlaceMapCreditProps) {
  if (!details) return null;
  if (details.area_km2 !== null && details.area_km2 > 0) return <ExtentLine areaKm2={details.area_km2} />;
  if (!readFromAnObject(details) && !details.address?.from_map && !namedARuinByTheMap(details.metadata)) return null;
  return (
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
      <OsmCreditLink />
    </Typography>
  );
}
