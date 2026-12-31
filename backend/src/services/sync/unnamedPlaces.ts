/**
 * Why a place a Wikidata kind holds is out when the run did not name it
 * (#3887): what the local copy of Wikidata says of its item now.
 *
 * A kind names what its questions gather, and an item that lost what they ask
 * by is gathered no more: the Albear Aqueduct in Havana, whose item states no
 * coordinate since the dump of 2026-12-21. Each cause is a change the place is
 * in the catalogue to show, since a run admits no item without it. Where
 * nothing of that changed, the reason the rule gave when it last read the
 * place still holds, and stays.
 */

import { ADMITTED_CODES, why, type AdmissionCode, type AdmissionWhy } from '@tyr/shared/admission';
import { pool } from '../../db/index.js';
import { isQid } from './wikidataUtils.js';
import { namedByClass } from './places/gather.js';
import { BEST } from './subset/entities.js';
import { onEarthSql } from './subset/kit.js';
import type { UnnamedRow } from './syncContract.js';

interface ItemNow { id: string; held: boolean; placed: boolean; classes: string[] }

/** The reasons that say nothing a later run may repeat: no reason, a curator's, and what the copy is asked again. */
const NOT_KEPT: ReadonlySet<AdmissionCode> = new Set<AdmissionCode>([
  ...ADMITTED_CODES.filter((code) => code !== 'antiquities-department'),
  'not-in-run', 'gone-from-source', 'no-coordinate', 'curator', 'no-longer-listed', 'nothing-to-see',
]);

/** The rule's reason a refused row holds, where it is one that stands while the item is as it was. */
export const reasonThatStands = (row: UnnamedRow): AdmissionWhy | null =>
  (row.refusedFor && !NOT_KEPT.has(row.refusedFor.code) ? row.refusedFor : null);

/** Whether the reason is that the place's own item is gone, or says no more where it stands. */
export const isGone = ({ code, evidence }: AdmissionWhy): boolean =>
  code === 'gone-from-source' || (code === 'no-coordinate' && evidence.gone === true);

/** What the copy says of the items: whether it holds each, where it stands, and what it is. */
async function itemsNow(items: readonly string[]): Promise<Map<string, ItemNow>> {
  const { rows } = await pool.query<ItemNow>(
    `SELECT asked.id,
            EXISTS (SELECT 1 FROM wikidata_entities w WHERE w.id = asked.id) AS held,
            EXISTS (SELECT 1 FROM wikidata_claims c
                     WHERE c.subject = asked.id AND c.property = 'P625' AND c.rank >= 0 AND c.value ? 'latitude'
                       AND ${onEarthSql('c')} AND ${BEST('c')}) AS placed,
            ARRAY(SELECT c.value_item FROM wikidata_claims c
                   WHERE c.subject = asked.id AND c.property = 'P31' AND c.rank >= 0 AND c.value_item IS NOT NULL) AS classes
       FROM unnest($1::text[]) AS asked(id)`,
    [[...items]],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

/** The reasons a class gave: one of these already says what Wikidata calls the place. */
const BY_CLASS: ReadonlySet<AdmissionCode> = new Set<AdmissionCode>([
  'no-class', 'not-this-kind', 'another-kind', 'no-kind-yet', 'typed-not-this-kind', 'type-not-place', 'not-a-place-to-visit',
]);

function whyNow(row: UnnamedRow, item: ItemNow, classes: ReadonlySet<string> | null): AdmissionWhy | null {
  if (!item.held) return why('gone-from-source', { source: 'wikidata', what: 'item' });
  if (!item.placed) return why('no-coordinate', { gone: true });
  const stands = reasonThatStands(row);
  if (classes && !namedByClass(classes, item.classes) && !(stands && BY_CLASS.has(stands.code))) {
    return why('gone-from-source', { source: 'wikidata', what: 'class' });
  }
  return stands;
}

/**
 * Why each of the rows is out, by external id; one of which nothing is known
 * has no entry. A record that is no item of its own, a cast stood by a statement or one a
 * curator wrote, is not looked for in the copy. `classes` are the classes the kind asks by, null for a kind that
 * other things name places for as well: there a class outside them is no change.
 * A run that read the live service (`onSubset` false) can say nothing by the
 * copy, which may be older than what it read.
 */
export async function whyPlacesOut(
  rows: readonly UnnamedRow[], onSubset: boolean, classes: ReadonlySet<string> | null = null,
): Promise<Map<string, AdmissionWhy>> {
  const now = onSubset ? await itemsNow(rows.map((row) => row.externalId).filter(isQid)) : new Map<string, ItemNow>();
  return new Map(rows.flatMap((row) => {
    const item = now.get(row.externalId);
    const reason = item ? whyNow(row, item, classes) : reasonThatStands(row);
    return reason ? [[row.externalId, reason] as const] : [];
  }));
}
