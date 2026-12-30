/** The map library as the main map takes it. */

import * as maplibregl from 'maplibre-gl';

/** What an unchecked map asks of the map it extends. */
type MapClass = new (...args: ConstructorParameters<typeof maplibregl.Map>) => maplibregl.Map;

/**
 * A map that takes a layer, its paint and its filter as they are. MapLibre holds each against the style
 * specification, beside a copy of the whole style, and that takes a cheap phone some 40 ms as a page opens.
 */
export function unchecked(Base: MapClass): MapClass {
  return class extends Base {
    override addLayer(layer: maplibregl.AddLayerObject, beforeId?: string): this {
      this.style.addLayer(layer, beforeId, { validate: false });
      return this._update(true);
    }

    override setPaintProperty<K extends keyof maplibregl.AllPaintProperties>(id: string, name: K, value: maplibregl.AllPaintProperties[K], options?: maplibregl.StyleSetterOptions): this {
      return super.setPaintProperty(id, name, value, { validate: false, ...options });
    }

    override setFilter(id: string, filter?: maplibregl.FilterSpecification | null, options?: maplibregl.StyleSetterOptions): this {
      return super.setFilter(id, filter, { validate: false, ...options });
    }
  };
}

/** The layers are ours and the same for every visitor: a mistake in one is reported while it is written, not on the site. */
export const MAP_LIBRARY = import.meta.env.PROD ? { ...maplibregl, Map: unchecked(maplibregl.Map) } : maplibregl;
