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

import { BASEMAP_STYLE_URL } from './mapStyles';

export interface ThirdParty {
  readonly name: string;
  /** The hosts, `*.` for every name under one. */
  readonly hosts: readonly string[];
  /** What the browser fetches there, in the words of a visitor. */
  readonly what: string;
  /** When it does, and for whom where not for everybody. */
  readonly when: string;
}

const OPENFREEMAP_HOST = 'tiles.openfreemap.org';

/**
 * The server of a basemap the deployment chose (`BASEMAP_STYLE_URL`), where it is neither
 * OpenFreeMap's nor this site's own: no list written here could name it.
 */
export function chosenBasemap(styleUrl: string, own: string): ThirdParty[] {
  const { host } = new URL(styleUrl, own);
  if (host === OPENFREEMAP_HOST || host === new URL(own).host) return [];
  return [{
    name: host,
    hosts: [host],
    what: 'The map on the Discover page and in the tools a curator or an administrator works with',
    when: 'When one of those maps is on screen',
  }];
}

const CHOSEN = chosenBasemap(BASEMAP_STYLE_URL, window.location.origin);
/** Whether the maps beside the traveller's are OpenFreeMap's too, or on a ground the deployment chose. */
const ALL_MAPS = new URL(BASEMAP_STYLE_URL, window.location.origin).host === OPENFREEMAP_HOST;

export const THIRD_PARTIES: readonly ThirdParty[] = [
  {
    name: 'OpenFreeMap',
    hosts: [OPENFREEMAP_HOST],
    what: `The streets, water and buildings of the part of the map you are looking at${ALL_MAPS ? '. On the Discover page and in the tools of a curator or an administrator, the whole map' : ''}`,
    when: `When you bring the map near enough to see them${ALL_MAPS ? ', and when one of those other maps is on screen' : ''}`,
  },
  ...CHOSEN,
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
];
