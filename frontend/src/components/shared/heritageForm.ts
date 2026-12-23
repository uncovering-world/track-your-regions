/**
 * The correction dialog's form for a World Heritage Site's facts (#2648), as
 * plain values: what the dialog starts from and what a save sends. Only a fact
 * the curator changed is sent, since saving claims every fact it sends:
 * Seville's criteria corrected to (i)(ii)(iii)(vi) are claimed, and its area,
 * left at 12 ha, is not.
 */

import { HERITAGE_CRITERIA } from '@tyr/shared/heritage';
import type { HeritageCorrectionBody, HeritageRecord } from '../../api/heritage';

export interface HeritageForm {
  criteria: string[];
  area: string;
}

/** The form as the record holds the facts. */
export function formOf(record: HeritageRecord): HeritageForm {
  const { facts: listed } = record;
  return {
    criteria: [...(listed.criteria ?? [])],
    area: listed.area_ha === null ? '' : String(listed.area_ha),
  };
}

/** An area as typed, in hectares, or a word on what is wrong with it; null where nothing is typed. */
export function areaOf(typed: string): number | null | string {
  if (typed.trim() === '') return null;
  const area = Number(typed.replace(',', '.'));
  return Number.isFinite(area) && area > 0 ? area : 'More than 0 hectares';
}

/** The ten criteria in the List's order, of those ticked. */
const inOrder = (criteria: readonly string[]) => HERITAGE_CRITERIA.filter((code) => criteria.includes(code));

/**
 * What a save sends, without its reason: each fact the curator changed. An
 * `errors` entry names a fact the form cannot send as it stands.
 */
export function correctionOf(form: HeritageForm, record: HeritageRecord): {
  changes: Omit<HeritageCorrectionBody, 'reasonCode' | 'note' | 'regionId'>;
  errors: { area?: string; criteria?: string };
} {
  const { facts: listed } = record;
  const changes: Omit<HeritageCorrectionBody, 'reasonCode' | 'note' | 'regionId'> = {};
  const errors: { area?: string; criteria?: string } = {};
  const criteria = inOrder(form.criteria);
  if (criteria.length === 0) {
    // UNESCO's dataset gives Auschwitz Birkenau none: left unticked, nothing is sent.
    if ((listed.criteria ?? []).length > 0) errors.criteria = 'Tick at least one criterion';
  } else if (JSON.stringify(criteria) !== JSON.stringify(listed.criteria ?? [])) changes.criteria = criteria;
  const area = areaOf(form.area);
  if (typeof area === 'string') errors.area = area;
  else if (area !== null && area !== listed.area_ha) changes.areaHa = area;
  return { changes, errors };
}
