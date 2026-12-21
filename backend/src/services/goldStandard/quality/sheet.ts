/**
 * The review sheet of a city's catalogue quality (#3286, ADR-0270 decision 5, the fourth question): the places drawn
 * from the city's region lists, each with a verdict per check on what a traveller meets. `gold:quality draw` writes
 * it, a reviewer fills it, and `gold:quality score` reads it; this module is its one format.
 */
import { Document, isMap, isSeq, parse } from 'yaml';
import { z } from 'zod';

/** What a reviewer says of one check of one place. */
export const VERDICTS = ['right', 'wrong', 'cant_tell'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** The checks of a place, each on what a traveller meets. */
export const CHECKS = ['one_place', 'name', 'pin', 'picture', 'kind', 'whole', 'no_longer_there'] as const;
export type CheckName = (typeof CHECKS)[number];

/** The first screen of a region's list: a census, reviewed in full. */
export const HEAD = 'head';

const judgementSchema = z.strictObject({
  verdict: z.enum(VERDICTS).nullable(),
  /** where the verdict comes from: gold:compare, gold:view, a source's address, or the reviewer's own look */
  source: z.string().min(1).nullable(),
  note: z.string().nullable(),
});
export type Judgement = z.infer<typeof judgementSchema>;

const point = z.strictObject({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) });

const placeSchema = z.strictObject({
  id: z.number().int().positive(),
  name: z.string(),
  stratum: z.string().min(1),
  region: z.string(),
  kind: z.string(),
  /** null on a whole, which has no point of its own */
  point: point.nullable(),
  /** the Commons file the list shows, or the address of a picture we host */
  picture: z.string().nullable(),
  /** what the card names as the place's whole or the places it lies within */
  whole: z.string().nullable(),
  /** whether a list read shows it under "no longer there" */
  no_longer_there: z.boolean(),
  /** the gold subject the place was found as, when it is one */
  gold: z.string().nullable(),
  checks: z.strictObject(Object.fromEntries(CHECKS.map((check) => [check, judgementSchema])) as Record<CheckName, typeof judgementSchema>),
});
export type SheetPlace = z.infer<typeof placeSchema>;

const stratumSchema = z.strictObject({
  stratum: z.string().min(1),
  population: z.number().int().nonnegative(),
  drawn: z.number().int().nonnegative(),
  /** the places of the stratum with no point nor a frame of their places, kept since none can be placed outside the circle */
  without_point: z.number().int().nonnegative(),
});
export type SheetStratum = z.infer<typeof stratumSchema>;

const sheetSchema = z.strictObject({
  city: z.string().min(1),
  /** the commit of main the backend read was serving */
  sha: z.string().regex(/^[0-9a-f]{40}$/, 'a commit sha, all 40 digits'),
  api: z.string().min(1),
  read_at: z.iso.datetime(),
  seed: z.number().int().nonnegative(),
  circle: z.strictObject({ lat: z.number(), lon: z.number(), radius_km: z.number().positive() }),
  regions: z.array(z.strictObject({ id: z.number().int(), name: z.string() })),
  strata: z.array(stratumSchema),
  places: z.array(placeSchema),
});
export type Sheet = z.infer<typeof sheetSchema>;

/** A sheet that does not read, with every problem found in it. */
export class SheetError extends Error {
  constructor(readonly problems: string[]) {
    super(['The sheet does not read:', ...problems.map((problem) => `  - ${problem}`)].join('\n'));
  }
}

/** The problems of a sheet whose places and strata do not agree: a place dropped or moved by hand is one. */
function crossCheck(sheet: Sheet): string[] {
  const problems: string[] = [];
  const strata = new Map(sheet.strata.map((stratum) => [stratum.stratum, stratum]));
  if (strata.size !== sheet.strata.length) problems.push('a stratum is listed twice');
  const held = new Map<string, number>();
  const ids = new Set<number>();
  for (const place of sheet.places) {
    if (!strata.has(place.stratum)) problems.push(`place ${place.id} is in stratum ${place.stratum}, which the strata do not list`);
    if (ids.has(place.id)) problems.push(`place ${place.id} is listed twice`);
    ids.add(place.id);
    held.set(place.stratum, (held.get(place.stratum) ?? 0) + 1);
  }
  for (const stratum of sheet.strata) {
    if (stratum.drawn > stratum.population) problems.push(`stratum ${stratum.stratum} draws ${stratum.drawn} of ${stratum.population}`);
    if ((held.get(stratum.stratum) ?? 0) !== stratum.drawn) {
      problems.push(`stratum ${stratum.stratum} drew ${stratum.drawn} places and the sheet holds ${held.get(stratum.stratum) ?? 0}`);
    }
  }
  const head = strata.get(HEAD);
  if (head && head.drawn !== head.population) problems.push(`the head is a census and holds ${head.drawn} of ${head.population}`);
  return problems;
}

/** Read a sheet's text, held to the format and to itself. */
export function parseSheet(text: string): Sheet {
  const read = sheetSchema.safeParse(parse(text));
  if (!read.success) throw new SheetError(read.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`));
  const problems = crossCheck(read.data);
  if (problems.length > 0) throw new SheetError(problems);
  return read.data;
}

const HOW_TO_FILL = [
  ' The catalogue quality review sheet (docs/tech/gold-standard.md § Catalogue quality).',
  ' Each check of each place takes a verdict: right, wrong or cant_tell, on what a traveller meets,',
  ' and its source: gold:compare or gold:view where the gold decided it, else a source\'s address or "reviewer".',
  ' A check left null is counted as not judged. Places and strata are not added, removed or moved.',
].join('\n');

/** A node written on one line, where it is a map. */
function onOneLine(node: unknown): void {
  if (isMap(node)) node.flow = true;
}

/**
 * A sheet as YAML, one line a check, so a reviewer reads a place in a few lines. Nothing is written as an alias of
 * another node: every verdict is filled on its own line.
 */
export function renderSheet(sheet: Sheet): string {
  const doc = new Document(sheet, { aliasDuplicateObjects: false });
  doc.commentBefore = HOW_TO_FILL;
  const places = doc.get('places');
  for (const place of isSeq(places) ? places.items : []) {
    if (!isMap(place)) continue;
    onOneLine(place.get('point'));
    const checks = place.get('checks');
    for (const pair of isMap(checks) ? checks.items : []) onOneLine(pair.value);
  }
  onOneLine(doc.get('circle'));
  return doc.toString({ lineWidth: 0 });
}
