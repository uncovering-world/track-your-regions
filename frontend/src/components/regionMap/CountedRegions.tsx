import { useEffect } from 'react';
import { Layer, Source, useMap } from 'react-map-gl/maplibre';
import type { ExpressionSpecification } from 'maplibre-gl';
import { PLACES_SLOT } from '../../constants/atlasStyle';
import type { MapTokens } from '../../theme/tokens';
import { countedBandPaint, countedHullPaint, countedWashPaint, pigmentOf } from './layerStyles';
import { washTile } from './washTile';

interface CountedProps {
  /** The counted regions, by id; those the tiles do not hold draw nothing. */
  ids: readonly number[];
  shown: boolean;
  /** Whether the shading of all the places lies under the regions: with no region open. */
  overShading: boolean;
  colours: MapTokens;
}

const isOneOf = (ids: readonly number[]): ExpressionSpecification => ['in', ['get', 'region_id'], ['literal', [...ids]]];
/**
 * What a layer reads of a region in the tiles at the poles, which hold its land and its border apart
 * (`tile_shapes()`, #3816): the land ends on the edge of the flat map, and that edge is no border.
 */
export const LAND: ExpressionSpecification = ['==', ['geometry-type'], 'Polygon'];
export const BORDER: ExpressionSpecification = ['!', ['has', 'at_pole']];
/** A region drawn by its hull, the simple shape round an archipelago, which also covers the water between its islands. */
export const IS_HULL: ExpressionSpecification = ['==', ['get', 'using_hull'], true];
/**
 * These regions, where their own shape is drawn. What marks a visit is laid out for them alone: a layer that
 * merely shows nothing for the rest is laid out for every region of the world, and costs what it would if it showed.
 */
export const isLand = (ids: readonly number[], part: ExpressionSpecification = BORDER): ExpressionSpecification => ['all', part, ['!', IS_HULL], isOneOf(ids)];
const seen = (shown: boolean) => ({ visibility: shown ? 'visible' as const : 'none' as const });

/** The watercolour over the counted regions of the source it stands in, which hands it `source`. A pattern cannot follow a feature state, so the ids are its filter. */
export function CountedWash({ id, ids, shown, overShading, colours, source }: CountedProps & { id: string; source?: string }) {
  const { current } = useMap();
  // The map asks for the picture by its name when it first needs it, and again after a change of theme has left it without any.
  useEffect(() => {
    const map = current?.getMap();
    map?.setMissingStyleImageResolver((wanted) => {
      const pigment = pigmentOf(wanted);
      if (pigment && !map.hasImage(wanted)) map.addImage(wanted, washTile(pigment));
    });
  }, [current]);
  return (
    <Layer beforeId={PLACES_SLOT} id={id} type="fill" source={source} source-layer="regions"
      filter={isLand(ids, LAND)} layout={seen(shown)} paint={countedWashPaint(overShading, colours)} />
  );
}

/** The visited regions under or beside those the open level draws, from the tiles of the smallest regions. */
export function CountedRegions({ url, ...props }: CountedProps & { url: string }) {
  return (
    <Source key={url} id="counted-regions-vt" type="vector" tiles={[url]}>
      <Layer beforeId={PLACES_SLOT} id="counted-region-hull" type="fill" source-layer="regions" filter={['all', LAND, IS_HULL, isOneOf(props.ids)]}
        layout={seen(props.shown)} paint={countedHullPaint(props.overShading, props.colours)} />
      <CountedWash id="counted-region-wash" {...props} />
      <Layer beforeId={PLACES_SLOT} id="counted-region-band" type="line" source-layer="regions" filter={isLand(props.ids)}
        layout={{ ...seen(props.shown), 'line-join': 'round' }} paint={countedBandPaint(props.colours)} />
    </Source>
  );
}
