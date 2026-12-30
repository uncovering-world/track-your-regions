/**
 * What a curator typed to name an outline (#2471): an OpenStreetMap way or
 * relation by its id or its page's address, or a Wikimedia Commons map file by
 * its name or its page's address.
 *
 * Nothing of the address is ever asked: it is read here for the object it
 * names, and the reader asks that object of its own service
 * (`readOutline.ts`), so no text a curator sends chooses a host.
 */

/** An object an outline can be read from. `ref` is how it is kept and shown. */
export type OutlineObject =
  | { origin: 'osm'; osmType: 'W' | 'R'; osmId: string; ref: string }
  | { origin: 'commons'; file: string; ref: string };

/** The object, the sentence that refuses it, or null where the text names nothing of the kind. */
type Named = OutlineObject | string | null;

const HOW = 'Give way/123, relation/123, Data:Name.map, or the address of its page.';
const OSM_HOSTS: ReadonlySet<string> = new Set(['www.openstreetmap.org', 'openstreetmap.org']);
/** MediaWiki's own limit on a title, in bytes, its namespace left out. */
const TITLE_BYTES = 255;
/** What no MediaWiki title holds, control characters among them. */
// eslint-disable-next-line no-control-regex -- a title holds no control character, and this is where one is refused
const NOT_IN_A_TITLE = /[#<>[\]|{}\u0000-\u001f\u007f\ufffd]/;

/** The way or relation `text` names as `way/123`, a node refused for what it is. */
function osmObjectOf(text: string): Named {
  const named = /^(way|relation|node)[/ ](\d{1,15})$/i.exec(text);
  if (!named) return null;
  const type = named[1].toLowerCase();
  if (type === 'node') return 'A node is a single point, which has no outline. Name a way or a relation.';
  const osmId = String(Number(named[2]));
  if (osmId === '0') return `That is not an object of OpenStreetMap. ${HOW}`;
  return { origin: 'osm', osmType: type === 'way' ? 'W' : 'R', osmId, ref: `${type}/${osmId}` };
}

/** The map file `text` names as `Data:Name.map`, spelled as Commons spells a title. */
function commonsFileOf(text: string): Named {
  const named = /^data:(.*)$/i.exec(text);
  if (!named) return null;
  const title = named[1].replace(/[_\s]+/g, ' ').trim();
  if (!/^.+\.map$/i.test(title)) return 'Only a map file of Commons draws an outline. Its name ends in .map.';
  if (NOT_IN_A_TITLE.test(title) || Buffer.byteLength(title) > TITLE_BYTES) return `Commons has no file of that name. ${HOW}`;
  const file = `${title[0].toUpperCase()}${title.slice(1, -4)}.map`;
  return { origin: 'commons', file, ref: `Data:${file}` };
}

/** The object an address of a page of either service names. */
function objectAt(address: URL): Named {
  if (OSM_HOSTS.has(address.hostname)) {
    const page = /^\/((?:way|relation|node)\/\d+)(?:\/|$)/.exec(address.pathname);
    return page ? osmObjectOf(page[1]) : null;
  }
  if (address.hostname !== 'commons.wikimedia.org' || !address.pathname.startsWith('/wiki/')) return null;
  try {
    return commonsFileOf(decodeURIComponent(address.pathname.slice('/wiki/'.length)));
  } catch {
    return null;
  }
}

/** The object `typed` names, or the sentence a curator reads where it names none an outline can come from. */
export function outlineObjectOf(typed: string): OutlineObject | string {
  const text = typed.trim();
  const address = /^https?:\/\//i.test(text) && URL.canParse(text) ? new URL(text) : null;
  return (address ? objectAt(address) : osmObjectOf(text) ?? commonsFileOf(text))
    ?? `That names no outline. ${HOW}`;
}
