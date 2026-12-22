/**
 * The fields of UNESCO's `whc001` export the World Heritage run reads, and no
 * others: the catalog asks the export for these by name (`catalog.ts`), and the
 * run reads them off the local copy (`unescoApi.ts`).
 *
 * Asking for the 22 fields the importer reads, rather than all 54, took the
 * answer from 24 MB to 3.7 MB: the descriptions in six languages and the video
 * captions are most of the dataset by weight, and the run uses none of them.
 *
 * Every name here was checked against the dataset on 2026-08-21, which is how a
 * four-year-old bug surfaced: the code asked for `criteria`, a field this
 * dataset does not have and never had, so all 1272 imported sites carried no
 * criterion tag at all. The real field is `criteria_txt`, "(i)(ii)(iii)(iv)"
 * for the Bamiyan Valley, and asking the portal for the list by name is what
 * makes a wrong name a 400 with the field named in it, rather than silence.
 *
 * **Keyed by the record's own fields**, so the request and the type the importer
 * reads cannot name a field differently: a key `UnescoApiRecord` does not
 * declare fails to compile here, and so does a field it declares that this
 * list leaves out. The second is the one the portal cannot catch: a read of
 * a field nobody asked for is `undefined` on every record and an error
 * nowhere, which is how every site came to be proposed with no type (#1231).
 */

import type { UnescoApiRecord } from './types.js';

const REQUESTED: Record<keyof UnescoApiRecord, true> = {
  id_no: true,
  name_en: true, name_fr: true, name_es: true, name_ru: true, name_ar: true, name_zh: true,
  short_description_en: true, short_description_fr: true,
  category: true, geo_point_2d: true,
  // Not `main_image_url`, `main_image_author` or `main_image_copyright`: the
  // picture they describe is the World Heritage Centre's own, which its terms
  // do not let this product show, so the run takes a site's picture from
  // Commons instead and has no use for the portal's (ADR-0043, #557).
  date_inscribed: true, secondary_dates: true, danger: true, danger_list: true, criteria_txt: true,
  area_hectares: true, components_list: true,
};

export const UNESCO_EXPORT_FIELDS: readonly string[] = Object.keys(REQUESTED);
