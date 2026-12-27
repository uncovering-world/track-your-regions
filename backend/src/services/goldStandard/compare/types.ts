/**
 * The comparison's common form (#3249): a catalogue place or work brought into
 * the gold's statement form, so one comparison reads both sides alike.
 */

export type Sort = 'place' | 'work';

export interface Point { lat: number; lon: number }

/** One statement as the catalogue holds it, in the gold's terms: a period's ends are EDTF dates of the model's subset. */
export interface CatalogueStatement {
  value?: unknown;
  role?: string;
  from?: string;
  until?: string;
  /** a maker held by attribution, not known for certain */
  attributed?: true;
}

/** A catalogue subject: a place (`experiences`) or a work (`treasures`), with what the gold compares it on. */
export interface CatalogueSubject {
  sort: Sort;
  id: number;
  name: string;
  /** a place a kind admitted that no curator has passed yet, so no traveller is shown it */
  waiting?: true;
  /** every name a traveller may know it by: its name and its aliases */
  names: string[];
  ids: { wikidata: string[]; whc: string[]; osm: string[] };
  point: Point | null;
  /** a field's statements, by the field table's name; a relation's value is the other subject's catalogue key */
  statements: Record<string, CatalogueStatement[]>;
  /** the kinds it is shown in, by the coverage register's slug, each with the membership's statements */
  kinds: Record<string, Record<string, CatalogueStatement[]>>;
}

/** A catalogue subject's key, `place:12` or `work:7`, which a relation's value names. */
export function catalogueKey(sort: Sort, id: number): string {
  return `${sort}:${id}`;
}
