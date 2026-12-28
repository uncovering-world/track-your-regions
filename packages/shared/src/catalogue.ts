/**
 * How many objects a region hands over at once.
 *
 * Neither surface that reads a region is paginated — there is no "load more"
 * in the map sidebar and none in Discover — so a `limit` below the region's
 * size is not a page, it is silent truncation, and the map builds its markers
 * from the same array, so a dropped row's pin goes too. The backend takes the
 * best known of each kind in turn, so what a cut drops is the least known of
 * the fullest kinds.
 *
 * The route's ceiling and what the client asks for are the same number,
 * declared once so the two sides cannot disagree about it (#789). It does not
 * hold the largest region whole: Europe on the Administrative world view holds
 * more places than this, and read whole its list would put the page past its
 * byte budget (#657, `docs/tech/performance.md` § Known breaches and gaps,
 * which holds the dated measurement). So a list that holds fewer than its
 * `total` says so (`CutListLine`), and one kind's list asks for its kind
 * (`kindId`) rather than being picked out of a cut list of every kind (#3410).
 */
export const WHOLE_REGION_LIMIT = 5000;

/**
 * How many of a region's places with a picture, the best known first, come with it
 * and their line when the web asks for the list, and how many it may ask for at once
 * after that (#3718). The first is what a list opens on and a little more, so
 * it opens without a second read.
 */
export const CARDS_WITH_LIST = 60;
export const PLACE_CARDS_MAX = 100;
