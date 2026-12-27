/**
 * The comparison's third step (#3249, ADR-0270 decision 3): each declared field
 * of each found subject, by the field's class. A statement of the gold and one of
 * the catalogue are one when their values, roles and periods agree, a period's
 * ends each at the coarser of the two precisions. A field then:
 * - agrees, when every statement of each side is one of the other's;
 * - differs, when both sides state it and they do not agree;
 * - is only in the catalogue, or only in the gold.
 *
 * An acceptable field holds the catalogue to the values the gold accepts: a value
 * the gold names agrees, and one it says nothing of goes to review, never to an
 * error. A rule the gold writes in place of a value is a person's to apply, so a
 * value under it goes to review too.
 */
import { endsAgree } from '../edtf.js';
import { isDataset, isWhole, statementsOf } from '../fileSchema.js';
import type { GoldField } from '../registry.js';
import type { GoldSubject } from '../validate.js';
import { foldName, metresBetween, NEAR_METRES } from './align.js';
import type { CatalogueStatement, Point } from './types.js';

export type Outcome = 'agree' | 'differ' | 'review' | 'only in the catalogue' | 'only in the gold';

/** A gold statement as the comparison reads it: the value resolved, a relation's to its subject's key. */
export interface GoldStatement { value?: unknown; rule?: string; role?: string; from?: string; until?: string; attributed?: true }

/** A gold statement in its whole form, a withdrawn one left out; a relation's value resolved to a subject key. */
export function goldStatements(written: unknown, field: GoldField, subject: GoldSubject): GoldStatement[] {
  return statementsOf(written).flatMap((statement): GoldStatement[] => {
    const whole = isWhole(statement) ? statement : { value: statement };
    if (whole.withdrawn) return [];
    const resolved = (field.datatype === 'place' || field.datatype === 'work') && typeof whole.value === 'string' && !whole.value.includes('/')
      ? `${subject.city}/${whole.value}` : whole.value;
    return [{ value: resolved, rule: whole.rule, role: whole.role, from: whole.from, until: whole.until, ...(whole.attributed ? { attributed: true as const } : {}) }];
  });
}

/**
 * The share of common ground (`commonGround.ts`) from which a shape of another source and the catalogue's outline are
 * one ground: two sources never draw a park alike, and half of the ground of both together is more than a neighbour shares.
 */
export const ONE_GROUND = 0.5;

/**
 * An address as the page it opens: with or without its scheme, `www.`, the last slash of its path and its
 * percent-encoding, one page. An escaped percent sign and what follows `?` or `#` stay as written: they choose the page.
 */
function onePage(address: string): string {
  let plain = address;
  try {
    plain = decodeURI(address.replaceAll('%25', '%2525'));
  } catch {
    // an address no reader can decode is compared as written
  }
  return plain.replace(/^https?:\/\/(www\.)?/i, '').replace(/^([^?#]*)\/(?=[?#]|$)/, '$1');
}

/** Whether two texts of `field` are one: an address by its page, a name folded, a code as it stands. */
function textsAgree(field: GoldField, gold: string, catalogue: string): boolean {
  if (field.datatype === 'url') return onePage(gold) === onePage(catalogue);
  return field.datatype === 'text' || field.datatype === 'region' ? foldName(gold) === foldName(catalogue) : gold === catalogue;
}

/** Whether two values of `field` are one. */
export function valuesAgree(field: GoldField, gold: unknown, catalogue: unknown): boolean {
  if (field.datatype === 'none') return true;
  if (field.datatype === 'geometry' && field.domain?.geometry?.includes('POINT')) {
    const [a, b] = [gold as Point | undefined, catalogue as Point | undefined];
    return Boolean(a && b && typeof a.lat === 'number' && typeof b.lat === 'number') && metresBetween(a as Point, b as Point) <= NEAR_METRES;
  }
  if (field.datatype === 'geometry' && isDataset(gold)) {
    return ((catalogue as { common_ground?: number } | undefined)?.common_ground ?? 0) >= ONE_GROUND;
  }
  if (field.datatype === 'geometry') {
    const refs = (value: unknown): string[] => [(value as { osm?: string | string[] } | undefined)?.osm ?? []].flat();
    const held = refs(catalogue);
    return held.length > 0 && refs(gold).some((ref) => held.includes(ref));
  }
  if (field.datatype === 'number') return Math.abs(Number(gold) - Number(catalogue)) <= Math.max(0.01, Math.abs(Number(gold)) * 0.01);
  if (typeof gold === 'string' && typeof catalogue === 'string') {
    return textsAgree(field, gold, catalogue);
  }
  return gold === catalogue;
}

/** Whether a gold statement and a catalogue statement say one thing, however sure each is of it: value, role and period. */
function sameFact(field: GoldField, gold: GoldStatement, catalogue: CatalogueStatement): boolean {
  if (gold.value === undefined && gold.rule === undefined && field.datatype !== 'none') {
    // a bare end of a use, its value not known (`unnamedEnd`): only its end is compared
    return endsAgree(gold.until, catalogue.until);
  }
  if (!valuesAgree(field, gold.value, catalogue.value)) return false;
  if ((gold.role ?? null) !== (catalogue.role ?? null)) return false;
  if (!field.timed) return true;
  return endsAgree(gold.from, catalogue.from) && endsAgree(gold.until, catalogue.until);
}

/** Whether a gold statement and a catalogue statement are one: the same fact, held by both for certain or by both as attributed. */
export function statementsAgree(field: GoldField, gold: GoldStatement, catalogue: CatalogueStatement): boolean {
  return sameFact(field, gold, catalogue) && Boolean(gold.attributed) === Boolean(catalogue.attributed);
}

/**
 * How the catalogue is surer of a fact than the gold, or less sure (#3645): the maker is the gold's, and only the mark
 * is wrong. Null where the gold does not hold the fact, or holds it as surely.
 */
export function sureness(field: GoldField, gold: GoldStatement[], held: CatalogueStatement): 'states a guess as a fact' | 'states a fact as a guess' | null {
  const same = gold.filter((statement) => statement.rule === undefined && sameFact(field, statement, held));
  if (same.length === 0 || same.some((statement) => statementsAgree(field, statement, held))) return null;
  return held.attributed ? 'states a fact as a guess' : 'states a guess as a fact';
}

export interface FieldVerdict { outcome: Outcome; gold: GoldStatement[]; catalogue: CatalogueStatement[] }

/** One field of one found subject, or null when neither side states it. */
export function compareField(field: GoldField, gold: GoldStatement[], catalogue: CatalogueStatement[]): FieldVerdict | null {
  if (gold.length === 0 && catalogue.length === 0) return null;
  const verdict = (outcome: Outcome): FieldVerdict => ({ outcome, gold, catalogue });
  if (gold.length === 0) return verdict(field.goldClass === 'acceptable' ? 'review' : 'only in the catalogue');
  if (catalogue.length === 0) return verdict('only in the gold');
  const valued = gold.filter((statement) => statement.rule === undefined);
  const catalogueMet = catalogue.every((held) => valued.some((statement) => statementsAgree(field, statement, held)));
  if (field.goldClass === 'acceptable') {
    // the gold names the values it accepts, and need not hold every one of them
    return verdict(catalogueMet ? 'agree' : 'review');
  }
  const goldMet = valued.every((statement) => catalogue.some((held) => statementsAgree(field, statement, held)));
  return verdict(catalogueMet && goldMet ? 'agree' : 'differ');
}
