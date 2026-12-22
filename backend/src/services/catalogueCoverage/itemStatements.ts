/**
 * What Wikidata states about an item, in the terms a gold file is written in (ADR-0270): the statements of
 * the properties the gold states, each with its rank, qualifiers and references, and a date already in the
 * model's EDTF subset. A gold file's relation needs a source beyond Wikidata, so the references are printed
 * whole: an annotator sees at once which statement rests on nothing but Wikidata itself.
 */

import { z } from 'zod/v4';
import { wikiMap } from '../actionApiAnswer.js';

/** The properties a gold file states, in the order an annotator reads them. */
export const GOLD_PROPERTIES: readonly (readonly [string, string])[] = [
  ['P31', 'instance of'],
  ['P361', 'part of'],
  ['P527', 'has part'],
  ['P276', 'location'],
  ['P195', 'collection'],
  ['P189', 'location of discovery'],
  ['P144', 'based on'],
  ['P1877', 'after a work by'],
  ['P170', 'creator'],
  ['P84', 'architect'],
  ['P571', 'inception'],
  ['P1619', 'date of official opening'],
  ['P576', 'dissolved, abolished or demolished'],
  ['P3999', 'date of official closure'],
  ['P5817', 'state of use'],
  ['P793', 'significant event'],
  ['P625', 'coordinate location'],
  ['P757', 'World Heritage Site ID'],
  ['P1435', 'heritage designation'],
  ['P140', 'religion or worldview'],
  ['P825', 'dedicated to'],
  ['P547', 'commemorates'],
  ['P180', 'depicts'],
  ['P1448', 'official name'],
  ['P856', 'official website'],
];

/** A Wikidata snak's value as the API sends it. */
const snakSchema = z.object({
  property: z.string().optional(),
  snaktype: z.string().optional(),
  datavalue: z.object({ type: z.string().optional(), value: z.unknown().optional() }).optional(),
});
type Snak = z.output<typeof snakSchema>;

const snaksByProperty = wikiMap(z.record(z.string(), z.array(snakSchema)));

const claimSchema = z.object({
  mainsnak: snakSchema,
  rank: z.string().optional(),
  qualifiers: snaksByProperty.optional(),
  references: z.array(z.object({ snaks: snaksByProperty })).optional(),
});
export type Claim = z.output<typeof claimSchema>;

/** An item as `wbgetentities` answers it, with its statements whole. */
export const statementEntitySchema = z.object({
  labels: wikiMap(z.record(z.string(), z.object({ value: z.string() })).optional()),
  descriptions: wikiMap(z.record(z.string(), z.object({ value: z.string() })).optional()),
  sitelinks: wikiMap(z.record(z.string(), z.object({ title: z.string().optional() })).optional()),
  claims: wikiMap(z.record(z.string(), z.array(claimSchema)).optional()),
});
export type StatementEntity = z.output<typeof statementEntitySchema>;

/** Wikidata's time precisions, from a millennium (6) to a day (11). */
const DAY = 11;
const MONTH = 10;
const YEAR = 9;
const DECADE = 8;
const CENTURY = 7;

/**
 * A Wikidata time in the model's EDTF subset: `1843`, `1843-02`, `184X`, `18XX`, a year before the era with
 * its sign. A millennium and coarser precisions are no date the subset writes, and are shown as Wikidata
 * gives them, marked.
 */
export function edtfOf(value: { time: string; precision: number }): string {
  const match = /^([+-])(\d+)-(\d{2})-(\d{2})/.exec(value.time);
  if (!match) return `(${value.time})`;
  const [, sign, digits, month, day] = match;
  const year = digits.replace(/^0+(?=\d{4})/, '').padStart(4, '0');
  const era = sign === '-' ? '-' : '';
  if (value.precision >= DAY) return `${era}${year}-${month}-${day}`;
  if (value.precision === MONTH) return `${era}${year}-${month}`;
  if (value.precision === YEAR) return `${era}${year}`;
  // Wikidata stores a decade or a century as a year inside it: 1840 for the 1840s, 1801 to 1900 for the 19th
  if (value.precision === DECADE) return `${era}${year.slice(0, 3)}X`;
  // which century a year on its edge names is read differently by tools, so the year Wikidata holds is shown too
  if (value.precision === CENTURY) return `${era}${String(Math.ceil(Number(year) / 100) - 1).padStart(2, '0')}XX (Wikidata's year ${era}${year})`;
  return `(${value.time}, precision ${value.precision})`;
}

/** The item ids a snak names, for the labels to read. */
function idsOf(snak: Snak): string[] {
  const value = snak.datavalue?.value as { id?: string } | undefined;
  return snak.datavalue?.type === 'wikibase-entityid' && value?.id ? [value.id] : [];
}

/** Every item id the gold's statements of `entity` name, in values, qualifiers and references. */
export function namedIds(entity: StatementEntity | undefined): string[] {
  const ids = new Set<string>();
  for (const [property] of GOLD_PROPERTIES) {
    for (const claim of entity?.claims?.[property] ?? []) {
      for (const snak of [claim.mainsnak, ...Object.values(claim.qualifiers ?? {}).flat(), ...(claim.references ?? []).flatMap((ref) => Object.values(ref.snaks).flat())]) {
        for (const id of idsOf(snak)) ids.add(id);
      }
    }
  }
  return [...ids];
}

/** One snak's value in words: a label with its id, a date in EDTF, a point, a string. */
export function snakText(snak: Snak, labels: Map<string, string>): string {
  if (snak.snaktype === 'novalue') return '(no value)';
  if (snak.snaktype === 'somevalue') return '(unknown value)';
  const value = snak.datavalue?.value;
  switch (snak.datavalue?.type) {
    case 'wikibase-entityid': {
      const id = (value as { id: string }).id;
      return `${labels.get(id) ?? '?'} (${id})`;
    }
    case 'time': return edtfOf(value as { time: string; precision: number });
    case 'globecoordinate': {
      const point = value as { latitude: number; longitude: number };
      return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;
    }
    case 'monolingualtext': return (value as { text: string }).text;
    case 'quantity': return (value as { amount: string }).amount.replace(/^\+/, '');
    case 'string': return String(value);
    default: return '(no value)';
  }
}

/** A reference in words: what it is stated in and the URL it gives, or that it is only an import from a Wikipedia. */
function referenceText(reference: { snaks: Record<string, Snak[]> }, labels: Map<string, string>): string {
  return Object.entries(reference.snaks)
    .filter(([property]) => ['P248', 'P854', 'P143', 'P4656', 'P813'].includes(property))
    .map(([property, snaks]) => {
      const words = snaks.map((snak) => snakText(snak, labels)).join(', ');
      if (property === 'P143' || property === 'P4656') return `imported from ${words}`;
      if (property === 'P813') return `retrieved ${words}`;
      return words;
    })
    .join(' · ') || '(a reference with none of stated in, URL or import)';
}

/** One statement's lines: its value with rank and qualifiers, then each reference or that it has none. */
function claimLines(property: string, name: string, claim: Claim, labels: Map<string, string>): string[] {
  const rank = claim.rank && claim.rank !== 'normal' ? ` [${claim.rank}]` : '';
  const qualifiers = Object.entries(claim.qualifiers ?? {})
    .map(([qualifier, snaks]) => `${qualifier} ${snaks.map((snak) => snakText(snak, labels)).join(', ')}`);
  const qualified = qualifiers.length > 0 ? ` {${qualifiers.join('; ')}}` : '';
  const references = (claim.references ?? []).map((reference) => `      ref: ${referenceText(reference, labels)}`);
  return [`   ${property} ${name}: ${snakText(claim.mainsnak, labels)}${rank}${qualified}`, ...(references.length > 0 ? references : ['      no reference'])];
}

/** The lines an annotator reads for one item: its label and English article, then each statement of the gold's properties. */
export function statementLines(id: string, entity: StatementEntity | undefined, labels: Map<string, string>): string[] {
  const label = entity?.labels?.en?.value ?? '(no English label)';
  const article = entity?.sitelinks?.enwiki?.title ?? 'no English Wikipedia article';
  return [
    `## ${id} | ${label} | ${article}`,
    ...GOLD_PROPERTIES.flatMap(([property, name]) => (entity?.claims?.[property] ?? []).flatMap((claim) => claimLines(property, name, claim, labels))),
  ];
}
