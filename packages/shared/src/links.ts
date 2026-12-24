/**
 * Which address a place's links may hold, declared once for the run that
 * writes a website, the curator's form and the card that shows it: neither
 * UNESCO's page (#1851) nor a domain a stranger has taken (#3542).
 *
 * UNESCO's page about a World Heritage site is the place's `unescoUrl`, which
 * UNESCO's run writes (#1538). Wikidata's official website (P856) of some
 * heritage items is that same page, so a Wikidata kind's run would store it as
 * the place's own website, and the card would show "Official website" and
 * "UNESCO page" opening one page: Gelati Monastery's
 * `http://whc.unesco.org/en/list/710` beside its `https://whc.unesco.org/en/list/710`.
 */

const WORLD_HERITAGE_CENTRE = /^https?:\/\/whc\.unesco\.org(?:[/:?#]|$)/i;

/** Whether an address is the World Heritage Centre's (`whc.unesco.org`), which is never a place's own website. */
export function isWorldHeritageCentreUrl(url: string): boolean {
  return WORLD_HERITAGE_CENTRE.test(url.trim());
}

/** What stands on a domain that was a place's own and is somebody else's now. */
export interface TakenOverDomain {
  /** The place whose website it was. */
  was: string;
  /** What a visitor meets there, as the object of "shows": "a gambling site". */
  shows: string;
  /** The day it was seen there, YYYY-MM-DD. */
  seen: string;
}

/**
 * Domains a place let lapse and a stranger took (#3542). Sources go on naming
 * them: Wikidata states `monuraf.net` as the African Renaissance Monument's
 * official website, and it opens a gambling site. Each was opened on the day it
 * names. A subdomain is the domain's owner's too.
 *
 * Only a domain that has passed to somebody else stands here. A dead site has no
 * reader to mislead, and one with a break-in is still its place's own. An entry
 * goes when the place has its domain back.
 */
export const TAKEN_OVER_DOMAINS: Readonly<Record<string, TakenOverDomain>> = {
  '2000habesha.com': { was: 'the 2000 Habesha restaurant, Addis Ababa', shows: 'a gambling site', seen: '2026-12-23' },
  'bangkokdolls.com': { was: 'the Bangkok Dolls Museum', shows: 'a blog on online casinos', seen: '2026-12-24' },
  'bjdgy.com': { was: 'the Grand View Garden, Beijing', shows: 'an unrelated site on games and software', seen: '2026-12-24' },
  'cairotower.net': { was: 'the Cairo Tower', shows: 'a parked address', seen: '2026-12-22' },
  'cck-ship.ru': { was: 'the Capital Shipping Company, Moscow', shows: "a stranger's site", seen: '2026-12-23' },
  'frankiespizzabytheslice.com': { was: "Frankie's Pizza, Sydney", shows: 'another business', seen: '2026-12-22' },
  'hram-alekseevskii.ru': { was: 'the parish of St Alexius, Samarkand', shows: 'an advertisement of casinos', seen: '2026-12-22' },
  'im-ka.gr': { was: 'the Metropolis of Kalavryta and Aigialeia, Greece', shows: 'an offer of the domain for sale', seen: '2026-12-24' },
  'jardimbotanicodajuda.com': { was: 'the Ajuda Botanical Garden, Lisbon', shows: 'a gambling site', seen: '2026-12-24' },
  'jardinesdemandor.com': { was: 'the Mandor Gardens, Aguas Calientes', shows: 'a gambling site', seen: '2026-12-21' },
  'joelouistheatre.com': { was: 'the Joe Louis Theatre, Bangkok', shows: 'a moving company', seen: '2026-12-24' },
  'kruaapsorn.com': { was: 'Krua Apsorn, Bangkok', shows: 'a parked address', seen: '2026-12-24' },
  'melnikovhouse.org': { was: 'the Melnikov House, Moscow', shows: 'an offer of the domain for sale', seen: '2026-12-23' },
  'monuraf.net': { was: 'the African Renaissance Monument, Dakar', shows: 'a gambling site', seen: '2026-12-24' },
  'nscdelhi.org': { was: 'the National Science Centre, Delhi', shows: 'a gambling site', seen: '2026-12-23' },
  'queengallery.org': { was: "the Queen's Gallery, Bangkok", shows: 'football streams', seen: '2026-12-24' },
  'rtmmm.org': { was: "the Red Terror Martyrs' Memorial Museum, Addis Ababa", shows: 'articles on business and beauty', seen: '2026-12-23' },
  'sanavymuseum.co.za': { was: 'the South African Naval Museum', shows: 'a music download site', seen: '2026-12-23' },
  'seanspanorama.co': { was: "Sean's Panorama, Sydney", shows: 'another business', seen: '2026-12-22' },
  'skmpsc.org': { was: 'the Kalka Mandir, Delhi', shows: 'a gambling site', seen: '2026-12-24' },
  'strandbadwannsee.de': { was: 'the Wannsee lido, Berlin', shows: 'the site of another organisation', seen: '2026-12-22' },
  'surajkundmela.co.in': { was: 'the Surajkund crafts fair', shows: 'an unrelated firm', seen: '2026-12-23' },
  'waverleycemetery.com': { was: 'Waverley Cemetery, Sydney', shows: 'a betting site', seen: '2026-12-22' },
};

const HOST = /^https?:\/\/(?:[^/?#@]*@)?([^/:?#]+)/i;

/** The taken-over domain an address stands on, with what is known of it, or null. */
export function takenOverDomain(url: string): (TakenOverDomain & { domain: string }) | null {
  const host = HOST.exec(url.trim())?.[1].toLowerCase().replace(/\.$/, '');
  const domain = host && Object.keys(TAKEN_OVER_DOMAINS).find(known => host === known || host.endsWith(`.${known}`));
  return domain ? { domain, ...TAKEN_OVER_DOMAINS[domain] } : null;
}

/** Why an address is no place's website, as a curator reads it, or null where its domain is not a taken-over one. */
export function takenOverWords(url: string): string | null {
  const known = takenOverDomain(url);
  if (!known) return null;
  const seen = new Date(known.seen).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return `${known.domain} was the website of ${known.was}. The domain has a new owner: it showed ${known.shows} on ${seen}, so no card links it.`;
}

/** Whether an address may be shown and stored as a place's own website: neither UNESCO's page nor a stranger's. */
export function isOwnWebsite(url: string): boolean {
  return !isWorldHeritageCentreUrl(url) && takenOverDomain(url) === null;
}
