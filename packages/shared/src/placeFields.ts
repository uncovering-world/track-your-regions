/**
 * The fields a run writes about a place: whose each one is, and whether a
 * reader is shown it (ADR-0153, ADR-0139).
 *
 * **Whose.** A field is the place's or one kind's, by what it means (ADR-0153).
 * The place's name, picture, coordinate, outline, Wikidata item, website and
 * makers are the place's whichever kind offers it. What UNESCO's list says of
 * an inscription is the World Heritage kind's, in tables of its own keyed by
 * its membership (`heritage.*`, `@tyr/shared/heritage`, #2648), so two kinds
 * of one place never write over each other, and UNESCO's page about a site is
 * the place's, like a website (ADR-0138).
 *
 * **Shown.** A gated source may not overwrite what a reader can already see
 * (ADR-0025), so the gate asks a curator about a rewrite of a field a reader is
 * shown and passes a rewrite of one no reader is shown (`unseen`), recording it
 * as such. The review card marks the second kind of row "readers do not see
 * this". Both read this mark, so marking a field shown is what makes the gate
 * hold its next rewrite. That change owes one more thing (ADR-0139 decision 3):
 * the values written while the field was unseen, filed with `passedTheGate:
 * unseen`, go back to a curator as one held question per place. Nothing does
 * that yet; the change that flips a mark builds it.
 *
 * Measured on 2026-10-23 against every surface a visitor reads a place on: the
 * expanded row in Map mode (`ExperienceExpandedDetails`), Discover's card and
 * detail panel (`ExperienceCard`, `ExperienceDetailPanel`), the hover cards
 * (`HoverPreviewCard`, `DiscoverHoverCard`), the point card (`PointCard`), the
 * place's links (`PlaceLinks`), the picture's credit (`ImageCreditLine`), the
 * extent (`ExtentLine`), and what the server derives for them from the stored
 * rows (`in_danger` and `danger_since` from the stays on the Danger List,
 * `date_inscribed` from the listing, `db/inscription.ts`). A field none of
 * them reads, directly or through the server, is `unseen`.
 *
 * Keyed by the name a run's change record gives the field: a column as
 * `computeChangeSet` names it, `metadata.<key>` for a key of the run's record,
 * `makers` for the place's makers (`@tyr/shared/makers`), `heritage.<fact>` for what the list says of a World Heritage Site,
 * `subjects.<line>` for a monument's subject lines, and
 * `nameLocal` for every language of the local names, which are reported as
 * `nameLocal.<lang>`. A field a run writes with no entry here fails
 * `placeFields.test.ts` in the backend.
 */

export type ReaderMark = 'shown' | 'unseen';

/** Whose a field is: the place's, or the kind's whose run writes it. */
export type FieldOwner = 'place' | 'kind';

export interface PlaceField {
  mark: ReaderMark;
  owner: FieldOwner;
}

const place = (mark: ReaderMark): PlaceField => ({ mark, owner: 'place' });
const kind = (mark: ReaderMark): PlaceField => ({ mark, owner: 'kind' });

/** Each field of a place a run writes. */
export const PLACE_FIELDS: Readonly<Record<string, PlaceField>> = {
  name: place('shown'),
  subtitle: place('shown'),
  description: place('shown'),
  // The type within the kind, which the run's record names as a column and the
  // membership stores (ADR-0084).
  type: kind('shown'),
  imageUrl: place('shown'),
  location: place('shown'),
  boundary: place('shown'),
  // No surface draws a local name: the experience response carries the map and
  // nothing renders it (#734).
  nameLocal: place('unseen'),
  // Labels the run derives from other facts; no read returns them (#570).
  tags: place('unseen'),

  'metadata.website': place('shown'),
  'metadata.wikipediaUrl': place('shown'),
  'metadata.imageCredit': place('shown'),
  'metadata.wikidataQid': place('unseen'),
  // How famous the item is, in Wikipedia editions: the item's, whichever kind
  // read it. Measured each pass, so never diffed.
  'metadata.sitelinksCount': place('unseen'),
  // What OpenStreetMap said about the outline (ADR-0059 decision 2), which goes
  // with the outline it describes (ADR-0146).
  'metadata.osm': place('unseen'),
  // What a marker of a famous person's life says, as the map writes it
  // (ADR-0277), quoted on its card in Map mode and in Discover (`MarkedLives`).
  'metadata.inscription': place('shown'),
  // The OpenStreetMap object that marker was read from, its tag and the day
  // (ADR-0059 decision 2).
  'metadata.markerObject': place('unseen'),
  // The run's mark of what it took from UNESCO's dataset (ADR-0149); a reader
  // sees the credit it answers for, never the mark.
  'metadata.unesco': place('unseen'),
  // UNESCO's page about the site, a link a traveller reads like a website, which
  // places no World Heritage membership holds keep too (ADR-0138).
  'metadata.unescoUrl': place('shown'),
  // Whom or what the place commemorates, the line "Commemorates: Abraham
  // Lincoln" on its card in Map mode and in Discover (#2144): the place's,
  // whichever kind's run read it, so a memorial church keeps it under Places of
  // worship. Only Public art's and Monuments & memorials' runs read it, as rows
  // of its own (`@tyr/shared/commemorates`, #2650); another run takes it off
  // only once neither stands behind it (ADR-0190).
  'subjects.commemorates': place('shown'),
  // The people and figures a work depicts, the line "Depicts: Jesus Christ" on
  // Christ the Redeemer's card (#2404, #2436): read and kept as whom it
  // commemorates is, and never said as a dedication.
  'subjects.depicts': place('shown'),

  // A place's periods (#2578, ADR-0217): what a run reports of them, the
  // periods in which the place stood and the end of a use, each a whole list
  // and the place's whichever kind's run read it. The card's dates line shows
  // them (`datesLine`), but their gate is `lifetimeWrites.ts`'s (a view that only fills in what the
  // place holds passes, any other difference and the end of the place's
  // standing are asked under a gated source where a reader sees the place),
  // not this mark.
  stood: place('unseen'),
  used: place('unseen'),
  // An institution's founding (#3105), which a card's dates line says
  // ("Founded in 1830"), gated by `lifetimeWrites.ts` as a use is: it takes
  // no place on or off a list.
  founded: place('shown'),
  // A place's ruins (#3135, ADR-0267), which a card's dates line says ("In
  // ruins since 1943"): a fill the run reads from a ruin class, a ruinous
  // state or a ruins tag, gated by `lifetimeWrites.ts`. It takes no place on
  // or off a list.
  ruined: place('shown'),

  // What the list says of a World Heritage Site, the kind's (#2648). A card
  // says the year it was inscribed while it is listed ("Inscribed: 1996") and
  // the In Danger badge while a stay is open; no surface shows the criteria or
  // the area, though the area sets how far the site's points pair. Their gate
  // is `heritageWrites.ts`'s, which reads these marks.
  'heritage.listing': kind('shown'),
  'heritage.danger': kind('shown'),
  'heritage.criteria': kind('unseen'),
  'heritage.area': kind('unseen'),

  // Who made the place and in what role, the card's makers list (#2651):
  // the place's, read by the seven place kinds' runs from `P170` and `P84`
  // as rows of its own (`@tyr/shared/makers`, `makerWrites.ts`).
  makers: place('shown'),
};

/**
 * The fields a curator can claim, per table that holds a claim (`curated_fields`,
 * ADR-0225 decision 7): a claimed field keeps the curator's value, and every
 * run keeps it. A column by its name, a metadata key as `metadata.<key>` (never
 * the bare column, ADR-0077 decision 3), a World Heritage fact as
 * `heritage.<fact>`. The schema's CHECK on each table is the same list
 * (`db/init/02-gate.sql`, a work's in `db/init/06-works.sql`), held to this one
 * by a type in the backend.
 */
export const CLAIM_FIELDS = {
  experiences: [
    'name', 'name_local', 'subtitle', 'description', 'tags', 'location', 'boundary', 'path',
    'image_url',
    // Both its texts, the English one too (ADR-0312).
    'address',
    'metadata.website', 'metadata.wikipediaUrl', 'metadata.imageCredit', 'metadata.descriptionAdaptedFrom',
    'metadata.unescoUrl',
    // What a famous person's marker says, typed whole where the map cut it (ADR-0279).
    'metadata.inscription',
    // Whom the place commemorates and what it depicts, as its subject lines
    // hold them (#2650's dedication slice).
    'subjects.commemorates', 'subjects.depicts',
    // Who made it and in what role, as its makers list holds them (#2651).
    'makers',
    // The institution's founding, as its periods hold it (#3174): a curator's
    // date, or a curator's word that it has none, which no run fills again.
    'founded',
    // The place's ruins, as its periods hold them (#3135): a curator's list,
    // or a curator's word that it has none, which no run fills again.
    'ruined',
    // Its spans not in worship, as its periods hold them (#3254), kept as
    // the ruins are.
    'secular',
  ],
  // A membership's: its admission, its type within the kind, a part's
  // confirmed Wikidata items (ADR-0200), and what the List says of a World
  // Heritage Site (#2648).
  source_records: [
    'admission', 'type', 'wikidata_items', 'heritage.criteria', 'heritage.area', 'heritage.danger',
  ],
  // A work's: its title, its makers, when it was made (the made_* date,
  // #2651) and its picture; the list is the CHECK of db/init/06-works.sql.
  treasures: ['name', 'artists', 'made', 'image_url'],
} as const;

export type ClaimTable = keyof typeof CLAIM_FIELDS;
export type ClaimField<T extends ClaimTable> = (typeof CLAIM_FIELDS)[T][number];

/** The local names' prefix: `nameLocal.ko` is marked as `nameLocal`. */
const NAME_LOCAL_PREFIX = 'nameLocal.';

/** A field's mark, or null where the field has none. */
export function placeFieldMark(field: string): ReaderMark | null {
  const key = field.startsWith(NAME_LOCAL_PREFIX) ? 'nameLocal' : field;
  return Object.hasOwn(PLACE_FIELDS, key) ? PLACE_FIELDS[key].mark : null;
}

/** Whether no reader is shown a field of a place. An unmarked field is not. */
export function placeFieldUnseen(field: string): boolean {
  return placeFieldMark(field) === 'unseen';
}
