/**
 * Every server that is not this deployment's and that a visitor's browser
 * contacts by itself, by who runs it (#1177). The privacy page draws this list.
 *
 * `thirdPartyHosts.test.ts` reads the web's sources and fails on a host the
 * browser loads from that is not here, and on one here that nothing loads from
 * any more. A host only linked to is not on the list: it is contacted when a
 * person follows the link. The hosts a redirect or a map style leads to are on
 * it, since the browser goes there unasked.
 */

export interface ThirdParty {
  readonly name: string;
  /** The hosts, `*.` for every name under one. */
  readonly hosts: readonly string[];
  /** What the browser fetches there, in the words of a visitor. */
  readonly what: string;
  /** When it does, and for whom where not for everybody. */
  readonly when: string;
}

export const THIRD_PARTIES: readonly ThirdParty[] = [
  {
    name: 'OpenStreetMap',
    hosts: ['tile.openstreetmap.org'],
    what: 'The map on the Discover page and in the tools a curator or an administrator works with',
    when: 'When one of those maps is on screen',
  },
  {
    name: 'OpenFreeMap',
    hosts: ['tiles.openfreemap.org'],
    what: 'The streets, water and buildings of the part of the map you are looking at',
    when: 'When you bring the map near enough to see them',
  },
  {
    name: 'OpenMapTiles',
    hosts: ['fonts.openmaptiles.org'],
    what: 'The letters and figures drawn on a map',
    when: 'When a map shows a name or a number',
  },
  {
    name: 'Wikimedia',
    hosts: ['commons.wikimedia.org', 'upload.wikimedia.org', 'thumb.wikimedia.org'],
    what: 'Pictures of places, works and regions',
    when: 'When a picture is on screen',
  },
  {
    name: 'Google',
    hosts: ['accounts.google.com', '*.googleusercontent.com'],
    what: 'Its sign-in page, and your Google profile picture',
    when: 'When you sign in with Google, and then wherever your picture is shown',
  },
  {
    name: 'Apple',
    hosts: ['appleid.apple.com'],
    what: 'Its sign-in page',
    when: 'When you sign in with Apple',
  },
  {
    name: 'EOX',
    hosts: ['tiles.maps.eox.at'],
    what: 'The satellite view',
    when: 'When a curator turns it on to place a point',
  },
  {
    name: 'CARTO',
    hosts: ['basemaps.cartocdn.com', 'tiles.basemaps.cartocdn.com'],
    what: 'The pale map under a region being edited',
    when: 'On the admin panel and in the region editor',
  },
];
