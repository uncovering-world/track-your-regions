/**
 * What a place shows that a curator added while confirming a group (#3737,
 * ADR-0268 decision 4): Hilton Moscow Leningradskaya, one of the Seven Sisters.
 *
 * Such a place holds the curator's record in the whole and no other, so no
 * source's run reads its Wikidata item: a hotel is of no kind the place pass
 * gathers. The pass's last steps read the item here, off the local Wikidata
 * subset, and give the place the item's picture with its credit, its English
 * description, its article, its official website and its lifetime. The place
 * takes no kind by it.
 *
 * The rules are the ones other places live by. The fields are decided as a
 * World Heritage part's are (`decide`, `componentContentWriter.ts`) and written
 * by the same writer: one a curator claimed is left alone, and one the item no
 * longer states is cleared. The curator who ticked the item in the list
 * published it, so nothing waits at a gate. The lifetime goes through the gate
 * every run's does (`writeLifetime`), which keeps a curator's dates. It is read
 * with no kind's rule, so an end the item states is written as the end of the
 * place's use ("In use until 2005") and never takes the place off a list, and it
 * asks nothing: the card that asks about dates reads records in kinds, and a
 * question about this place would reach nobody.
 *
 * A place that comes to hold a record of a source leaves the set, and shows
 * what that record gives. An item the subset does not keep was not read, and
 * its place keeps what it holds.
 */

import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS, STATEMENT_SOURCE_ID, membershipAdmittedSql } from '../../db/membership.js';
import { writePartPlaceFields } from '../../db/partFieldsWriter.js';
import { isStorableHttpUrl } from '../../types/urlSafety.js';
import { heldSubset } from '../dumps/wikidata/subsetTables.js';
import { withArticleYears } from './articleYears/reading.js';
import { articleYearsRun } from './articleYears/run.js';
import { chosenArticles, heldArticles } from './articleChoice.js';
import { creditsForRun } from './commonsCredits.js';
import { decide, type ContentDecision } from './componentContentWriter.js';
import { keptValues, type StatedValues } from './heldValues.js';
import { creditToWrite, type ImageCredit } from './imageCredit.js';
import { writeLifetime, type LifetimeView } from './lifetimeWrites.js';
import { readLifetimes } from './places/lifetime.js';
import { entitiesOf, termsOf } from './subset/entities.js';
import { subsetRunner } from './subset/reader.js';
import { pictureOf, picturesOf, websiteOf, websitesOf } from './subset/values.js';
import type { SyncProgress } from './types.js';

/** A place in the set, and what it shows of what its item may give. */
interface AddedPart extends Pick<ContentDecision, 'claims' | 'old_image' | 'old_credit' | 'old_subtitle' | 'old_article' | 'old_website'> {
  id: number;
  item: string;
  /** The curator's record in the whole, the lowest where the place is in several. */
  record_id: number;
}

/** What the item gives its place. */
interface ItemGives {
  image: string | null;
  credit: ImageCredit | null;
  subtitle: string | null;
  article: string | null;
  website: string | null;
  /** Every value the item states as equally good as the ones here, by fact (`heldValues.ts`). */
  stated: StatedValues;
  lifetime: LifetimeView | undefined;
}

/**
 * The places whose records are a curator's in a whole, or a part-of
 * statement's beside one, and whose one identifying Wikidata item is therefore
 * read by no source. `$1` narrows them to the places given, null for all.
 */
const ADDED_PARTS = `
  SELECT e.id, items.item, records.record_id, e.curated_fields AS claims,
         NULLIF(e.image_url, '') AS old_image,
         CASE WHEN jsonb_typeof(e.metadata -> 'imageCredit') = 'object' THEN e.metadata -> 'imageCredit' END AS old_credit,
         NULLIF(e.subtitle, '') AS old_subtitle,
         NULLIF(e.metadata ->> 'wikipediaUrl', '') AS old_article,
         NULLIF(e.metadata ->> 'website', '') AS old_website
    FROM (SELECT rec.experience_id, min(rec.id) FILTER (WHERE rec.source_id = ${CURATOR_SOURCE_ID} AND ${membershipAdmittedSql('rec')}) AS record_id
            FROM ${MEMBERSHIPS} rec
           WHERE rec.experience_id IN (SELECT added.experience_id FROM ${MEMBERSHIPS} added
                                        WHERE added.source_id = ${CURATOR_SOURCE_ID} AND ($1::int[] IS NULL OR added.experience_id = ANY($1)))
           GROUP BY rec.experience_id
          HAVING bool_and(rec.kind_id IS NULL AND rec.source_id IN (${CURATOR_SOURCE_ID}, ${STATEMENT_SOURCE_ID}))) records
    JOIN experiences e ON e.id = records.experience_id
    JOIN LATERAL (SELECT min(pi.value) AS item FROM place_identifiers pi
                   WHERE pi.experience_id = e.id AND pi.scheme = 'wikidata' AND pi.identifies
                  HAVING count(*) = 1) items ON true
   WHERE records.record_id IS NOT NULL
   ORDER BY e.id`;

/** What the subset states of the parts' items, by item; an item it does not keep has no entry. */
async function readItems(items: string[], progress: SyncProgress): Promise<Map<string, ItemGives>> {
  const entities = await entitiesOf(items);
  const kept = [...entities.keys()];
  if (kept.length === 0) return new Map();
  const run = subsetRunner();
  const terms = await termsOf(kept, ['en']);
  const articles = await chosenArticles(run, kept, { heldOf: heldArticles });
  const { views: lifetimes } = await withArticleYears(
    await readLifetimes(run.sparql, kept.map(item => ({ key: item, qid: item }))), item => item, articleYearsRun(run.sparql, progress),
  );
  const pictures = new Map(kept.map(item => [item, pictureOf(entities.get(item)!.entity.claims?.P18)]));
  const credits = await creditsForRun(pictures.values(), progress);
  const address = (url: string | null | undefined) => (url && isStorableHttpUrl(url) ? url : null);
  return new Map(kept.map(item => {
    const { claims } = entities.get(item)!.entity;
    const image = pictures.get(item) ?? null;
    return [item, {
      image,
      credit: (image && credits.get(image)) || null,
      subtitle: terms.get(item)?.description ?? null,
      article: address(articles.get(item)),
      website: address(websiteOf(claims?.P856)),
      stated: { imageUrl: picturesOf(claims?.P18), website: websitesOf(claims?.P856) },
      lifetime: lifetimes.get(item),
    }];
  }));
}

/** The credit written with the item's picture: the one read, else the one the place holds for the same file, else the file's page. */
function creditOf(part: AddedPart, gives: ItemGives): ImageCredit | null {
  const stored = part.old_image
    ? { imageUrl: part.old_image, credit: part.old_credit, hasCredit: part.old_credit !== null, imageClaimed: false }
    : undefined;
  return creditToWrite(gives.credit ?? undefined, stored, gives.image).imageCredit ?? null;
}

/** What the item gives the place, as the place keeps it: the picture and the website it shows stay while the item states them as equally good (ADR-0341). */
function keptOf(part: AddedPart, gives: ItemGives): ItemGives {
  const kept = keptValues(
    { imageUrl: gives.image, website: gives.website }, gives.stated,
    { imageUrl: part.old_image, imageCredit: part.old_credit, website: part.old_website },
  );
  return {
    ...gives,
    ...(kept.imageUrl ? { image: kept.imageUrl, credit: part.old_credit } : {}),
    ...(kept.website ? { website: kept.website } : {}),
  };
}

/** Write what the item gives the place `id`, read again under its lock. Answers whether anything the place shows changed. */
function writePart(id: number, item: string, read: ItemGives): Promise<boolean> {
  return inTransaction(async client => {
    const locked = await lockExperience(client, id);
    if (!locked) return false;
    // A curator's claim, another item or a source's record may have come since the set was read.
    const { rows: [part] } = await client.query<AddedPart>(ADDED_PARTS, [[id]]);
    if (!part || part.item !== item) return false;
    const gives = keptOf(part, read);
    const { changes, write } = decide({
      ...part, would: null, gated_visible: false,
      new_image: gives.image, new_credit: creditOf(part, gives), new_subtitle: gives.subtitle,
      new_article: gives.article, new_website: gives.website,
    });
    if (Object.keys(write).length > 0) await writePartPlaceFields(client, locked.lock, [{ partId: id, fields: write }]);
    // Filed as the part-of statements' source, whose parts these are: the curator's own source marks dates a curator set.
    const dated = gives.lifetime
      ? await writeLifetime(client, locked.lock, { id: part.record_id, kindId: null }, gives.lifetime,
        { sourceId: STATEMENT_SOURCE_ID, gated: false, held: false })
      : null;
    return changes.some(change => !change.curatedConflict) || (dated?.changes.length ?? 0) > 0;
  });
}

/** What the step came to: the places in the set, the ones it changed, and the ones it could not write. */
export interface AddedPartsTally {
  places: number;
  changed: number;
  failed: number;
}

/**
 * Give every place a curator added with a group what its Wikidata item states.
 * Answers null where no subset is held. One place's failed write is logged and
 * leaves the others'.
 */
export async function fillAddedParts(progress: SyncProgress): Promise<AddedPartsTally | null> {
  if (!await heldSubset()) return null;
  const { rows: parts } = await pool.query<AddedPart>(ADDED_PARTS, [null]);
  const tally: AddedPartsTally = { places: parts.length, changed: 0, failed: 0 };
  if (parts.length === 0) return tally;
  const items = await readItems([...new Set(parts.map(({ item }) => item))], progress);
  for (const { id, item } of parts) {
    const gives = items.get(item);
    if (!gives) continue;
    if (progress.cancel) break;
    try {
      if (await writePart(id, item, gives)) tally.changed += 1;
    } catch (error) {
      console.error('[Added parts] Place %s could not be given what %s states:', id, item, error);
      tally.failed += 1;
    }
  }
  return tally;
}

/** The step's clause on the closing line, or null where nothing changed or failed. */
export function addedPartsSentence({ changed, failed }: AddedPartsTally): string | null {
  const places = (count: number) => `${count} place${count === 1 ? '' : 's'} added with a group`;
  const said = [
    ...(changed > 0 ? [`brought ${places(changed)} up to date with Wikidata`] : []),
    ...(failed > 0 ? [`${places(failed)} could not be written, for the cause in the server log`] : []),
  ];
  return said.length > 0 ? said.join('; ') : null;
}
