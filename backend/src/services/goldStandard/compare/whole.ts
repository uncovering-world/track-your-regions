/**
 * A sight that stands in several places against the gold (#3908): Moscow's seven Stalinist towers, which are one
 * sight together, and a sculpture cast several times for several cities. The gold holds the sight as a whole with a
 * file for each of its places, and the catalogue holds it as a whole with its parts, and a cast at a museum it offers
 * as that museum's work (ADR-0355). It says which places the site lacks, which it draws off their spot, which it
 * shows that the gold does not know, and what a visitor is shown of each: its name, and the sight it belongs to.
 *
 * A city's own comparison reads a box around the city, so it cannot answer this of a work whose casts stand on
 * several continents.
 */
import type { PoolClient } from 'pg';
import { hasPinSql, linkedForReaderSql, partRecordShownSql, placeOrPartOfferedSql, publishedContentSql } from '../../../db/readerPredicates.js';
import { MEMBERSHIPS, placeAdmittedSql } from '../../../db/membership.js';
import { placeWorkTiesSql } from '../../../db/visits.js';
import { statementsOf, statementValue } from '../fileSchema.js';
import type { GoldSubject } from '../validate.js';
import { noLongerStands, venuesToday } from '../view/view.js';
import { notDeniedSql } from './catalogue.js';
import { goldNames, goldPoint, metresBetween, NEAR_METRES, wholesOf } from './align.js';
import { table } from './report.js';
import type { Point } from './types.js';

/** One place of the sight as the gold holds it. */
export interface GoldPart { gold: GoldSubject; items: string[]; point: Point | null; /** nothing of it is there to see today */ gone: boolean }

/** One place of the sight as the site holds it: a place of its own, or a museum's work. */
export interface HeldPart {
  /** the place whose card a visitor opens: the part, or the museum that holds the work */
  placeId: number;
  /** the museum's work, where the cast is one */
  workId: number | null;
  name: string;
  items: string[];
  point: Point | null;
}

export interface Placed { gold: GoldPart; held: HeldPart; metres: number | null }
export interface WholeReport {
  whole: GoldSubject;
  /** the sight itself on the site; `waiting` where no curator has passed it, so no visitor is shown it or its places */
  heldWhole: { id: number; name: string; waiting: boolean } | null;
  placed: Placed[];
  lacking: GoldPart[];
  /** shown by the site and in no gold file, each with the nearest place of the gold the site lacks */
  beyond: { held: HeldPart; nearest: { gold: GoldPart; metres: number } | null }[];
}

/** What a visitor reads on the card of one place: its name, and the sights it is said to belong to. */
export interface Shown { name: string; belongsTo: string[] }

function itemsOf(subject: GoldSubject): string[] {
  return statementsOf(subject.data.ids?.wikidata).map(String);
}

/** The subjects a relation of `subject` names, as keys, a withdrawn statement left out. */
function named(subject: GoldSubject, field: string): string[] {
  return statementsOf((subject.data.statements as Record<string, unknown>)[field])
    .filter((statement) => !(statement as { withdrawn?: true }).withdrawn).map(statementValue)
    .filter((value): value is string => typeof value === 'string')
    .map((reference) => (reference.includes('/') ? reference : `${subject.city}/${reference}`));
}

/** The places of a whole in the gold: its parts, and the works of museums that are copies of it, at the point of the museum that shows them today. */
export function goldPartsOf(whole: GoldSubject, subjects: Map<string, GoldSubject>): GoldPart[] {
  return [...subjects.values()].flatMap((subject): GoldPart[] => {
    if (wholesOf(subject).includes(whole.key)) return [{ gold: subject, items: itemsOf(subject), point: goldPoint(subject), gone: noLongerStands(subject) }];
    if (!named(subject, 'copy_of').includes(whole.key)) return [];
    // where it hangs today: a cast lent or moved is looked for at the museum that shows it, not at one it left
    // one that has left them all is known by those it left, where the site may still show it
    const today = venuesToday(subject);
    const left = named(subject, 'held_at');
    const venues = (today.length > 0 ? today : left).map((key) => subjects.get(key)).filter((venue): venue is GoldSubject => venue !== undefined);
    return [{
      gold: subject, items: [...itemsOf(subject), ...venues.flatMap(itemsOf)],
      point: venues.map(goldPoint).find((point) => point !== null) ?? null, gone: today.length === 0 && left.length > 0,
    }];
  });
}

function metresApart(a: Point | null, b: Point | null): number | null {
  return a && b ? metresBetween(a, b) : null;
}

/**
 * Pair the gold's places with the site's: by an item both carry, then the nearest within reach, each used once. Those
 * that are gone come after those that stand, so that none takes the place of one that does.
 */
export function compareWhole(whole: GoldSubject, gold: GoldPart[], held: HeldPart[], heldWhole: WholeReport['heldWhole']): WholeReport {
  const placed: Placed[] = [];
  const left = new Set(held);
  const lacking = new Set(gold);
  const pair = (part: GoldPart, other: HeldPart): void => {
    placed.push({ gold: part, held: other, metres: metresApart(part.point, other.point) });
    lacking.delete(part);
    left.delete(other);
  };
  const pairAll = (parts: GoldPart[]): void => {
    const candidates = [...left];
    // an item two casts carry tells neither apart, so the ground decides between them
    const alone = (item: string): boolean => parts.filter((part) => part.items.includes(item)).length === 1
      && candidates.filter((part) => part.items.includes(item)).length === 1;
    for (const part of parts) {
      const other = [...left].find((candidate) => candidate.items.some((item) => part.items.includes(item) && alone(item)));
      if (other) pair(part, other);
    }
    const near = parts.flatMap((part) => candidates.map((other) => ({ part, other, metres: metresApart(part.point, other.point) })))
      .filter((entry): entry is { part: GoldPart; other: HeldPart; metres: number } => entry.metres !== null && entry.metres <= NEAR_METRES)
      .sort((a, b) => a.metres - b.metres);
    for (const { part, other } of near) if (lacking.has(part) && left.has(other)) pair(part, other);
  };
  pairAll(gold.filter((part) => !part.gone));
  pairAll(gold.filter((part) => part.gone));
  const nearest = (other: HeldPart): WholeReport['beyond'][number]['nearest'] => [...lacking].filter((part) => !part.gone)
    .map((part) => ({ gold: part, metres: metresApart(part.point, other.point) }))
    .filter((entry): entry is { gold: GoldPart; metres: number } => entry.metres !== null).sort((a, b) => a.metres - b.metres)[0] ?? null;
  return {
    whole, heldWhole, placed, lacking: gold.filter((part) => lacking.has(part)),
    beyond: held.filter((part) => left.has(part)).map((part) => ({ held: part, nearest: nearest(part) })),
  };
}

interface PartRow { place_id: number; work_id: number | null; name: string; items: string[] | null; lat: number | null; lon: number | null }

/**
 * The sight as the site offers it to a visitor, found by the gold's Wikidata item: the whole, and each place of it. One
 * that still waits for a curator is read with the places it would show once passed.
 */
export async function readHeldWhole(client: PoolClient, items: string[]): Promise<{ whole: WholeReport['heldWhole']; parts: HeldPart[] }> {
  const wholes = await client.query<{ id: number; name: string; waiting: boolean }>(
    `SELECT e.id, e.name, NOT ${placeOrPartOfferedSql('e')} AS waiting FROM experiences e
      WHERE e.merged_into_id IS NULL AND (${placeOrPartOfferedSql('e')} OR ${placeAdmittedSql('e')})
        AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m WHERE m.experience_id = e.id AND m.kind_id IS NOT NULL AND m.external_id = ANY($1::text[])
                      AND ${notDeniedSql('e.id', 'm.external_id')})
      ORDER BY waiting, e.id LIMIT 1`, [items]);
  const whole = wholes.rows[0] ?? null;
  if (!whole) return { whole, parts: [] };
  // a cast's record is filed under its own item and the statement that places it, `Q25338408$4f10…`
  const parts = await client.query<PartRow>(
    `SELECT e.id AS place_id, NULL::int AS work_id, e.name, ST_Y(e.pin) AS lat, ST_X(e.pin) AS lon,
            (SELECT array_agg(DISTINCT known.item) FROM (
               SELECT own.item FROM (SELECT split_part(m.external_id, '$', 1) AS item FROM ${MEMBERSHIPS} m WHERE m.experience_id = e.id) own
                WHERE ${notDeniedSql('e.id', 'own.item')}
               UNION SELECT pi.value FROM place_identifiers pi WHERE pi.experience_id = e.id AND pi.scheme = 'wikidata' AND pi.claims_identity) known
              WHERE known.item ~ '^Q[0-9]+$') AS items
       FROM experience_parts p JOIN experiences e ON e.id = p.part_id
      WHERE p.whole_id = $1 AND e.merged_into_id IS NULL AND (${placeOrPartOfferedSql('e')}
            OR ($2 AND ${hasPinSql('e')} AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} rec WHERE rec.experience_id = e.id AND rec.whole_id = p.whole_id AND ${partRecordShownSql('rec', 'e')})))
     UNION ALL
     SELECT v.id, t.id, v.name, ST_Y(v.pin), ST_X(v.pin),
            (SELECT array_agg(pi.value) FROM place_identifiers pi WHERE pi.experience_id = v.id AND pi.scheme = 'wikidata' AND pi.claims_identity)
       FROM ${placeWorkTiesSql()} tie
       JOIN treasures t ON t.id = tie.work_id
       JOIN experience_treasures et ON et.treasure_id = t.id
       JOIN experiences v ON v.id = et.experience_id
      WHERE tie.place_id = $1 AND ${linkedForReaderSql('v', 'et')} AND ${publishedContentSql('t')}
      ORDER BY 1, 2`, [whole.id, whole.waiting]);
  return {
    whole,
    parts: parts.rows.map((row) => ({
      placeId: row.place_id, workId: row.work_id, name: row.name, items: row.items ?? [],
      point: row.lat !== null && row.lon !== null ? { lat: row.lat, lon: row.lon } : null,
    })),
  };
}

const ground = (metres: number): string => (metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`);

/** What the report opens with: whether the site holds the sight, and whether a visitor is shown it. */
function standing(whole: WholeReport['heldWhole']): string {
  if (!whole) return 'The site does not hold it as one sight.';
  const held = `The site holds it as ${whole.name} [place ${whole.id}]`;
  return whole.waiting ? `${held}, which waits for a curator: no visitor is shown it yet.` : `${held}.`;
}

/** How the map names a dot of the sight, by the rule of `dotWords.ts` in the web's markers. */
const onTheMap = (casts: boolean): string => (casts
  ? 'On the map a dot says the work\'s name, and under it where that cast stands, which is the name on the cast\'s card.'
  : 'On the map a dot says the place\'s own name, and under it the sight it is a part of.');

/** The report in Markdown, for one sight; `casts` where the site shows it as one work cast several times. */
export function renderWhole(report: WholeReport, shown: Map<HeldPart, Shown>, casts = false): string {
  const name = goldNames(report.whole)[0] ?? report.whole.slug;
  const verb = report.heldWhole?.waiting ? 'Held' : 'Shown';
  // the gold says nothing of it is there, so the site is out of date whatever the distance
  const stale = report.placed.filter((entry) => entry.gold.gone);
  const stands = report.placed.filter((entry) => !entry.gold.gone);
  const unmeasured = stands.filter((entry) => entry.metres === null);
  const off = stands.filter((entry) => entry.metres !== null && entry.metres > NEAR_METRES);
  const gone = report.lacking.filter((part) => part.gone);
  const lacking = report.lacking.filter((part) => !part.gone);
  const visitor = (part: HeldPart): string[] => {
    const seen = shown.get(part);
    return seen ? [seen.name, seen.belongsTo.join(', ') || 'no sight named'] : ['no card', ''];
  };
  const section = (title: string, header: string[], body: string[][]): string[] => ['', `## ${title}: ${body.length}`, '', body.length > 0 ? table(header, body) : 'None.'];
  return [
    `# ${name}`,
    '',
    standing(report.heldWhole),
    ...(report.heldWhole && !report.heldWhole.waiting ? ['', onTheMap(casts)] : []),
    ...section(`${verb} where it stands`, ['gold', 'apart', 'name on its card', 'the sight it belongs to'],
      stands.filter((entry) => !off.includes(entry) && !unmeasured.includes(entry)).map((entry) => [entry.gold.gold.key, ground(entry.metres!), ...visitor(entry.held)])),
    ...section(`${verb}, and its spot not checked: one side has no point`, ['gold', 'name on its card', 'the sight it belongs to'],
      unmeasured.map((entry) => [entry.gold.gold.key, ...visitor(entry.held)])),
    ...section(`${verb} off its spot`, ['gold', 'apart', 'name on its card', 'the sight it belongs to'],
      off.map((entry) => [entry.gold.gold.key, ground(entry.metres!), ...visitor(entry.held)])),
    ...section(`${verb}, and no longer there`, ['gold', 'name on its card', 'the sight it belongs to'],
      stale.map((entry) => [entry.gold.gold.key, ...visitor(entry.held)])),
    ...section('Lacking', ['gold', 'name'], lacking.map((part) => [part.gold.key, goldNames(part.gold)[0] ?? part.gold.slug])),
    ...section('Not shown, and no longer there', ['gold', 'name'], gone.map((part) => [part.gold.key, goldNames(part.gold)[0] ?? part.gold.slug])),
    ...section(`${verb}, and in no gold file`, ['place', 'name on its card', 'the sight it belongs to', 'nearest the site lacks'],
      report.beyond.map(({ held, nearest }) => [String(held.placeId), ...visitor(held), nearest ? `${nearest.gold.gold.key}, ${ground(nearest.metres)}` : '—'])),
    '',
  ].join('\n');
}
