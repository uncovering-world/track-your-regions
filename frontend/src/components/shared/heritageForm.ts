/**
 * The correction dialog's form for a World Heritage Site's facts (#2648), as
 * plain values: what the dialog starts from, what a typed stay means, and what
 * a save sends. Only a fact the curator changed is sent, since saving claims
 * every fact it sends: Seville's criteria corrected to (i)(ii)(iii)(vi) are
 * claimed, and its area, left at 12 ha, is not.
 */

import { FIRST_LIST_YEAR, HERITAGE_CRITERIA } from '@tyr/shared/heritage';
import { isValidPlaceDate, latestDayOnEarth, periodOf } from '@tyr/shared/lifetime';
import type { HeritageCorrectionBody, HeritageRecord } from '../../api/heritage';
import type { HeritageDay } from '../../utils/heritageWords';

/** A day as typed: a year, a month picked from the list, a day; each '' where not given. */
export interface TypedDay { year: string; month: string; day: string }

/** One stay row of the form. `endedUnknown` keeps a stored stay that ended on a day not known. */
export interface StayRow { key: number; from: TypedDay; until: TypedDay; endedUnknown: boolean }

export interface HeritageForm {
  criteria: string[];
  area: string;
  stays: StayRow[];
}

const EMPTY_DAY: TypedDay = { year: '', month: '', day: '' };

const typedOf = (day: HeritageDay | null): TypedDay => (day
  ? { year: String(day.year), month: day.month === null ? '' : String(day.month), day: day.day === null ? '' : String(day.day) }
  : EMPTY_DAY);

let nextKey = 1;

/** A new, empty stay row. */
export function emptyStay(): StayRow {
  nextKey += 1;
  return { key: nextKey, from: EMPTY_DAY, until: EMPTY_DAY, endedUnknown: false };
}

/** The form as the record holds the facts. */
export function formOf(record: HeritageRecord): HeritageForm {
  const { facts: listed } = record;
  return {
    criteria: [...(listed.criteria ?? [])],
    area: listed.area_ha === null ? '' : String(listed.area_ha),
    stays: listed.stays.map((stay) => ({
      ...emptyStay(), from: typedOf(stay.from), until: typedOf(stay.until), endedUnknown: stay.ended && stay.until === null,
    })),
  };
}

/**
 * A typed day as the List can hold it: null where nothing is typed, undefined
 * where what is typed is no day of a stay (31 February, a day still ahead, a
 * year before the Convention).
 */
export function dayOfTyped(typed: TypedDay): HeritageDay | null | undefined {
  if (typed.year.trim() === '') return null;
  const year = Number(typed.year);
  if (!Number.isInteger(year) || year < FIRST_LIST_YEAR) return undefined;
  const month = typed.month === '' ? null : Number(typed.month);
  const day = month === null || typed.day.trim() === '' ? null : Number(typed.day);
  const date = { year, month, day, span: null, circa: false };
  const today = latestDayOnEarth(new Date());
  if (!isValidPlaceDate(date, today.year) || periodOf(date).first > periodOf({ ...today, span: null, circa: false }).first) return undefined;
  return { year, month, day };
}

type SentStay = NonNullable<HeritageCorrectionBody['stays']>[number];

/** A stay row as a save sends it, or a word on what is wrong with it. */
export function stayOf(row: StayRow): SentStay | string {
  const yearless = (typed: TypedDay) => typed.year.trim() === '' && (typed.month !== '' || typed.day.trim() !== '');
  if (yearless(row.from) || yearless(row.until)) return 'A year for the month';
  const from = dayOfTyped(row.from);
  const until = dayOfTyped(row.until);
  if (from === undefined || until === undefined) return `A day from ${FIRST_LIST_YEAR} to today`;
  const asDate = (day: HeritageDay) => ({ ...day, span: null, circa: false });
  if (from && until && periodOf(asDate(until)).last < periodOf(asDate(from)).first) return 'Ends before it begins';
  return { from, ended: until !== null || row.endedUnknown, until };
}

/** An area as typed, in hectares, or a word on what is wrong with it; null where nothing is typed. */
export function areaOf(typed: string): number | null | string {
  if (typed.trim() === '') return null;
  const area = Number(typed.replace(',', '.'));
  return Number.isFinite(area) && area > 0 ? area : 'More than 0 hectares';
}

/** The ten criteria in the List's order, of those ticked. */
const inOrder = (criteria: readonly string[]) => HERITAGE_CRITERIA.filter((code) => criteria.includes(code));

const sameStays = (a: readonly SentStay[], b: HeritageRecord['facts']['stays']): boolean => {
  const plain = (day: HeritageDay | null) => (day ? { year: day.year, month: day.month, day: day.day } : null);
  const said = (stays: ReadonlyArray<{ from: HeritageDay | null; ended: boolean; until: HeritageDay | null }>) =>
    JSON.stringify(stays.map((stay) => ({ from: plain(stay.from), ended: stay.ended, until: plain(stay.until) })));
  return said(a) === said(b);
};

/**
 * What a save sends, without its reason: each fact the curator changed. An
 * `errors` entry names a fact the form cannot send as it stands.
 */
export function correctionOf(form: HeritageForm, record: HeritageRecord): {
  changes: Omit<HeritageCorrectionBody, 'reasonCode' | 'note' | 'regionId'>;
  errors: { area?: string; stays: Record<number, string>; criteria?: string };
} {
  const { facts: listed } = record;
  const changes: Omit<HeritageCorrectionBody, 'reasonCode' | 'note' | 'regionId'> = {};
  const errors: { area?: string; stays: Record<number, string>; criteria?: string } = { stays: {} };
  const criteria = inOrder(form.criteria);
  if (criteria.length === 0) {
    // UNESCO's dataset gives Auschwitz Birkenau none: left unticked, nothing is sent.
    if ((listed.criteria ?? []).length > 0) errors.criteria = 'Tick at least one criterion';
  } else if (JSON.stringify(criteria) !== JSON.stringify(listed.criteria ?? [])) changes.criteria = criteria;
  const area = areaOf(form.area);
  if (typeof area === 'string') errors.area = area;
  else if (area !== null && area !== listed.area_ha) changes.areaHa = area;
  const stays: SentStay[] = [];
  for (const row of form.stays) {
    const stay = stayOf(row);
    if (typeof stay === 'string') errors.stays[row.key] = stay;
    else stays.push(stay);
  }
  if (stays.filter((stay) => !stay.ended).length > 1) errors.stays[form.stays.at(-1)?.key ?? 0] = 'Only one stay can still be open';
  if (Object.keys(errors.stays).length === 0 && !sameStays(stays, listed.stays)) changes.stays = stays;
  return { changes, errors };
}
