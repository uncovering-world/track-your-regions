import { Layer, Source } from 'react-map-gl/maplibre';
import type { ExpressionSpecification } from 'maplibre-gl';
import { PLACES_SLOT } from '../../constants/atlasStyle';
import type { MapTokens } from '../../theme/tokens';
import { countedBandPaint, countedFillPaint } from './layerStyles';

/** The visited regions under or beside those the open level draws, from the tiles of the smallest regions. */
export function CountedRegions({ url, ids, shown, colours }: { url: string; ids: readonly number[]; shown: boolean; colours: MapTokens }) {
  const filter: ExpressionSpecification = ['in', ['get', 'region_id'], ['literal', [...ids]]];
  const layout = { visibility: shown ? 'visible' as const : 'none' as const };
  return (
    <Source key={url} id="counted-regions-vt" type="vector" tiles={[url]}>
      <Layer beforeId={PLACES_SLOT} id="counted-region-fill" type="fill" source-layer="regions" filter={filter} layout={layout} paint={countedFillPaint(colours)} />
      <Layer beforeId={PLACES_SLOT} id="counted-region-band" type="line" source-layer="regions" filter={filter} layout={layout} paint={countedBandPaint(colours)} />
    </Source>
  );
}
