/**
 * Who a person was, in a few words, and the Wikipedia article their name links
 * to (#3363): "Austrian dramatist and poet (1791-1872)" of Franz Grillparzer.
 * For any source whose places are known by the people of a line, whether they
 * are on a list of ours or not.
 *
 * Read from the kept copies alone, and nothing is asked of an outside service.
 * The English article is the one English Wikipedia's structure ties to the item,
 * since Wikidata's copy holds the sitelinks of the entities it keeps, and few of
 * those are people. An item without one takes the article `chosenArticles`
 * keeps for a work: the one in the edition its readers read most. The words are
 * Wikidata's English description, whose copy names people it does not keep.
 *
 * What a copy does not say comes back as none, and so does everything where no
 * copy is held: the caller leaves what the place holds (`withHeldFacts`).
 */

import { tidyLabel } from '@tyr/shared/labels';
import { COLUMN_WIDTHS } from '../../../db/schema.generated.js';
import { chosenArticles } from '../articleChoice.js';
import { termsOf } from '../subset/entities.js';
import { subsetRunner } from '../subset/reader.js';
import { articleUrl } from '../subset/values.js';
import { structureArticlesOfItems } from '../wikipediaStructure.js';

export interface WhoTheyWere {
  articleUrl: string | null;
  description: string | null;
}

/** Who each item's person was, and their article, by item: an entry for every item asked. */
export async function whoTheyWere(items: readonly string[]): Promise<Map<string, WhoTheyWere>> {
  const asked = [...new Set(items)];
  if (!asked.length) return new Map();
  const [terms, titles] = await Promise.all([termsOf(asked, ['en']), structureArticlesOfItems(asked)]);
  const others = await chosenArticles(subsetRunner(), asked.filter(item => !titles.has(item)));
  return new Map(asked.map((item) => {
    const title = titles.get(item);
    const description = tidyLabel(terms.get(item)?.description ?? '');
    return [item, {
      articleUrl: title ? articleUrl(title) : others.get(item) ?? null,
      // Wikidata holds a description to the column's width, so a longer one is no description of its.
      description: description && description.length <= COLUMN_WIDTHS.experience_subjects.description ? description : null,
    }];
  }));
}
