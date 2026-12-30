/**
 * When a place standing on its own outline or line is drawn as it, and is a dot
 * until then (ADR-0330). The database holds the exact zoom at which its largest
 * piece is as long as the dot (`shape_min_zoom`); a map changes the dot for the
 * outline in quarters of a zoom, so that it draws its places anew four times a
 * zoom and not at every frame. The server sends the quarter a place is drawn
 * from, and the map, the list and the counts of the folded places compare it
 * with the quarter the view is at.
 */
const QUARTERS = 4;

/** Room for the rounding of a camera sent to an exact quarter, which may come to rest a hair below it. */
const SLACK = 1e-6;

/** The zoom a view draws its places at: the camera's, down to a quarter. */
export const drawnZoom = (zoom: number): number => Math.max(0, Math.floor(zoom * QUARTERS + SLACK) / QUARTERS);

/** The first quarter at which a place is its outline or line, from the exact zoom held for it. */
export const drawnFrom = (exactZoom: number): number => Math.ceil(exactZoom * QUARTERS) / QUARTERS;

/** Whether a view at this zoom draws a place as its outline or line rather than its dot. */
export const isDrawnAsItself = (fromZoom: number, zoom: number): boolean => drawnZoom(zoom) >= fromZoom;
