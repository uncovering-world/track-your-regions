/**
 * Where a picture may come from, and what counts as one — the rule the storing
 * side and the drawing side apply alike.
 *
 * A licence question before it is a technical one (ADR-0043). Wikimedia
 * Commons files are published to be reused with the author named, which is
 * what `ImageCreditLine` does; a photograph on somebody else's server carries
 * whatever terms that server carries, and the World Heritage Centre's are
 * explicit that its pictures "may not be copied or retransmitted by any means"
 * and that a site may "only link to, not replicate" them. So the rule cannot be
 * "any http(s) url": the product has to be able to say, of every picture it
 * draws, why it is allowed to draw it.
 *
 * Declared once because a host or a file type added on one side alone is a
 * picture that is stored and never drawn, or drawn and never storable
 * (#789). The storing side builds `isCommonsPictureUrl` and
 * `isDisplayablePictureUrl` on these; the drawing side builds `toThumbnailUrl`
 * and `extractImageUrl`. What differs between the two is what each side does
 * with a url, never which url is a picture.
 */

/** The hosts a picture on a card may come from. */
export const PICTURE_HOSTS = [
  'commons.wikimedia.org',
  'upload.wikimedia.org',
] as const;

/**
 * The file types a picture may be, read from the name the host serves it under.
 *
 * The evidence that a stored url is a picture at all, and what this repository
 * can check without asking somebody else's server on every write. Commons hosts
 * PDFs, videos and scanned books under the same `Special:FilePath` shape, and a
 * run that stored one of those would put an empty frame on a card exactly the
 * way `whc.unesco.org/document/<id>` did (#557).
 */
export const PICTURE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.tif', '.tiff', '.avif'] as const;

/** Is this host one of the picture hosts, or a subdomain of one? */
export function isPictureHost(hostname: string): boolean {
  return PICTURE_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

/**
 * Does this path end in a picture file's name?
 *
 * Decoded first, since Commons percent-encodes the name and `.jpg` may arrive
 * as `%2Ejpg`; a path that does not decode names no file this rule admits.
 */
export function namesAPictureFile(pathname: string): boolean {
  let name: string;
  try {
    name = decodeURIComponent(pathname).toLowerCase();
  } catch {
    return false;
  }
  return PICTURE_EXTENSIONS.some((ext) => name.endsWith(ext));
}

/**
 * Is this file actually one of Commons', on the host that serves every wiki's
 * uploads?
 *
 * `upload.wikimedia.org` serves the files of every Wikimedia project from one
 * host, and only the ones under `/wikipedia/commons/` are Commons files. The
 * others are a language edition's own uploads, and the English Wikipedia's
 * include fair-use files — a poster, an album cover — that no licence lets this
 * product show. The host alone does not say which; the path does.
 */
export function isCommonsPath(hostname: string, pathname: string): boolean {
  return !isUploadHost(hostname) || pathname.includes('/wikipedia/commons/');
}

/** The one host that serves every wiki's uploads, or a subdomain of it. */
export function isUploadHost(hostname: string): boolean {
  return hostname === 'upload.wikimedia.org' || hostname.endsWith('.upload.wikimedia.org');
}

/**
 * The file name, as the path spells it, of a Commons file on the upload host —
 * `/wikipedia/commons/a/ab/Name.jpg`, or a thumbnail of it,
 * `/wikipedia/commons/thumb/a/ab/Name.jpg/330px-Name.jpg` — or null for any
 * other host or path. Read once for both sides: the drawing side sizes the
 * file through `Special:FilePath`, and a run or a curator's save asks Commons
 * who took it (#1270). A browser's "copy image address" gives this shape.
 */
export function commonsUploadFileName(hostname: string, pathname: string): string | null {
  if (!isUploadHost(hostname)) return null;
  const stored = /^\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/.exec(pathname);
  return stored ? stored[1] : null;
}

/**
 * Is this the page *about* a file rather than the file?
 *
 * `commons.wikimedia.org/wiki/File:Louvre.jpg` ends the way a picture ends and
 * answers HTML — the description page, with the licence and the uploader on it.
 * The file itself is served under `Special:FilePath/` (or from `upload.`), and
 * only those are pictures to store or draw. A path that does not decode is read
 * as a page: nothing this rule admits is spelled that way.
 */
export function isDescriptionPage(pathname: string): boolean {
  try {
    return /^\/wiki\/File:/i.test(decodeURIComponent(pathname));
  } catch {
    return true;
  }
}

/**
 * The Commons page about the file a picture URL serves through
 * `Special:FilePath`, as Commons writes it in a credit's `detailsUrl`:
 * `…/Special:FilePath/Hungary%2C%20Pest.jpg` is
 * `https://commons.wikimedia.org/wiki/File:Hungary%2C_Pest.jpg`. Null for any
 * other URL, and for a name that does not decode.
 *
 * The region's list and its pins leave out a credit's `detailsUrl` where it is
 * this page, and the web puts it back from the picture beside it (#657): on
 * every Commons picture the catalogue held on 2026-12-16, 18,128 of 18,128,
 * the stored page was this one.
 */
export function commonsFilePage(pictureUrl: string | null | undefined): string | null {
  const served = pictureUrl ? /^https?:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/([^?#]+)$/.exec(pictureUrl) : null;
  if (!served) return null;
  let name: string;
  try {
    name = decodeURIComponent(served[1]);
  } catch {
    return null;
  }
  return `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(name.replaceAll(' ', '_'))}`;
}

/**
 * A Commons file's address as the catalogue stores one, its `Special:FilePath`
 * URL as Wikidata's query service writes it: every character but the
 * unreserved ones escaped. `file` is the name with its spaces, as an item states it.
 */
export function commonsPictureUrl(file: string): string {
  const escaped = encodeURIComponent(file).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `http://commons.wikimedia.org/wiki/Special:FilePath/${escaped}`;
}

/** The hosts of a file's page, the second as a phone opens it. */
const COMMONS_PAGE_HOSTS = new Set(['commons.wikimedia.org', 'commons.m.wikimedia.org']);

/**
 * The Commons picture an address a person pastes is of, as the catalogue
 * stores one, or null where it is of none: the file's own address on either of
 * the hosts that serve it, or the page about it, which is what the browser
 * shows of a file. Only the file's name is taken, so a port, a query or a
 * fragment never reaches what is stored.
 */
export function commonsPictureAt(address: string): string | null {
  const [, host, path] = /^https?:\/\/([^/?#@:]+)(?::\d+)?(\/[^?#]*)/i.exec(address.trim()) ?? [];
  if (host === undefined) return null;
  const hostname = host.toLowerCase();
  const uploaded = commonsUploadFileName(hostname, path);
  if (uploaded === null && !COMMONS_PAGE_HOSTS.has(hostname)) return null;
  let title: string;
  try {
    title = decodeURIComponent(uploaded ?? path).replace(/^\/wiki\/(?:File:|Special:FilePath\/)/i, '');
  } catch {
    return null;
  }
  const name = title.replaceAll('_', ' ').trim();
  // A title holds no slash, so what still has one is the path of another page.
  if (name === '' || name.includes('/') || !namesAPictureFile(encodeURIComponent(name))) return null;
  return commonsPictureUrl(name);
}

/**
 * The field a held picture is answered together with (ADR-0039, #1034).
 *
 * A picture and its credit are one answer: publishing or declining one reaches
 * the other, or a photograph could go on the site under nobody's name. The
 * server widens a selection across the pair (`heldSelection.ts`), and the
 * review card lays the pair out as one answer (`HeldAnswer.tsx`). The two
 * levels spell the picture differently — the object's changeset field is
 * `imageUrl`, a part's is its column `image_url` — while the credit is
 * `metadata.imageCredit` on both, so the partner depends on the level.
 */
export const HELD_CREDIT_FIELD = 'metadata.imageCredit';
const HELD_PICTURE_FIELD = { object: 'imageUrl', part: 'image_url' } as const;

/** The other half of a held picture's pair, or undefined for a field that has none. */
export function pictureCreditPartner(field: string, level: 'object' | 'part'): string | undefined {
  const picture = HELD_PICTURE_FIELD[level];
  if (field === picture) return HELD_CREDIT_FIELD;
  if (field === HELD_CREDIT_FIELD) return picture;
  return undefined;
}
