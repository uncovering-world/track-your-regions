/**
 * The basemap the repository does not serve, kept out of every headless run
 * (#2351).
 *
 * The smoke lane and the Lighthouse lane load the product's maps in headless
 * Chrome, and the maps draw on OpenFreeMap's style (`BASEMAP_STYLE_URL`,
 * `src/constants/mapStyles.ts`) or, near, its streets (`AtlasStreets`,
 * `src/components/regionMap/AtlasLayers.tsx`). OpenFreeMap serves the public
 * for free, which no test run should lean on. So no lane asks it: Chrome is told
 * the host does not resolve, and a request fails on the machine with
 * `net::ERR_NAME_NOT_RESOLVED` before anything is sent. The maps are then drawn
 * on a plain ground (`src/utils/basemap.ts`). Everything else a page
 * loads is fetched as a reader fetches it, the regions' own vector tiles from
 * Martin among it.
 */

/** The hosts no headless run asks: the public tile server. */
export const UNSERVED_BASEMAP_HOSTS = ['tiles.openfreemap.org'];

/** The Chrome switch that keeps those hosts from resolving. */
const notFound = (host) => 'MAP ' + host + ' ~NOTFOUND';
export const NO_UNSERVED_BASEMAP_FLAG = `--host-resolver-rules=${UNSERVED_BASEMAP_HOSTS.map(notFound).join(', ')}`;

/** A run's Chrome flags with that switch, refusing a second set of resolver rules it would silently replace. */
export function withoutUnservedBasemap(flags) {
  if (flags.some((flag) => flag.startsWith('--host-resolver-rules='))) {
    throw new Error('These Chrome flags already set --host-resolver-rules; merge them with NO_UNSERVED_BASEMAP_FLAG instead');
  }
  return [...flags, NO_UNSERVED_BASEMAP_FLAG];
}
