/**
 * A site stays while the object that once showed it is still a ruin on the map
 * (ADR-0359): the one place both tiers ask it, `sites.ts` of the world's and
 * `surroundingsSites.ts` of the surroundings'.
 *
 * Asked last: the site's own objects, the World Heritage List and a ruin under
 * its name come first, each with its own reason. The rule then runs again with
 * the kept object beside the site's own, so a refusal no ruin undoes stands: an
 * item Wikidata now types a massacre is refused whatever the object is.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import type { KeptObject } from '../osm/keptObjects.js';
import type { OsmObject } from '../osm/types.js';
import type { JudgedSite } from './sites.js';
import type { SiteVerdict } from './siteTest.js';

/**
 * Whether the rule turned a site away, so that a ruin on the map might undo it:
 * any refusal, since one ruin outweighs a town beside it (Volubilis), a lake or
 * a desert (`SITE_KILL_NATURAL`) and the city Wikidata calls it, and only the
 * rule asked again says which refusal is of that sort. `out`, a site of the
 * map's word alone that nothing on the map names, is asked of a held site only:
 * a refused one has no class of a site, and only a tag of its own opens the
 * door again.
 */
export function wantsARuin(verdict: SiteVerdict, kept: KeptObject): boolean {
  if (verdict.pass) return false;
  return !('out' in verdict) || kept.standing === 'held';
}

/**
 * A judged site with its kept object read beside its own, and the rule asked
 * again; as it was where the site's own objects hold it already, or where the
 * rule still turns the site away, whose reason is then the one it had.
 */
export function judgedWithKept(judged: JudgedSite, kept: KeptObject): JudgedSite {
  if (judged.objects.some((object) => object.ref === kept.object.ref)) return judged;
  const objects = [...judged.objects, kept.object];
  const verdict = judged.judge(objects);
  return verdict.pass ? { ...judged, verdict, objects } : judged;
}

/** Whether a site is in by its kept object, as the reason it is written with says. */
export function shownByKept(reason: AdmissionWhy | null | undefined): boolean {
  return reason?.evidence.keptObject !== undefined;
}

/** What the card says of a site its kept object shows: what the map calls the object now, null where it names it nothing. */
export function keptObjectWhy(objects: readonly OsmObject[], decidedBy: string | null): AdmissionWhy | undefined {
  const object = objects.find((one) => one.keptFrom && one.ref === decidedBy);
  if (!object) return undefined;
  return why('osm-site', { keptObject: object.tags['name:en'] ?? object.tags.name ?? null, element: object.ref });
}
