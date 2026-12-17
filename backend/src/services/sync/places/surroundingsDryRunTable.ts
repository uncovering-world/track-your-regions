/**
 * What a dry run of a class change prints (#3095): the places of other kinds
 * whose standing in the surroundings cut the change moves, read off two
 * builds of the pass's pool by the cut's own reading (`cutStandings`), each
 * with its reason before and after: the code, the neighbours counted and the
 * line of each test, and the best place around by readers after the change.
 *
 * A place moves when the cut lets it in under one pool and not under the
 * other. The cut is the tier's first step: a place it lets in is then put to
 * its kind's rule, which this table does not read, so a place no record holds
 * that enters here may still be refused by its kind (`DryRunFlip.record`).
 */

import { nearbyTopKeys, type AdmissionEvidence } from '@tyr/shared/admission';
import type { CutStanding } from './surroundingsTier.js';

/** What the catalogue holds of a place in the source: its record's admission, tier and code, none where it holds no record. */
export interface DryRunRecord {
  name: string;
  admission: string;
  tier: string | null;
  code: string | null;
}

/** One place whose standing the change moves: in one source, under each pool, and what the catalogue holds of it. */
export interface DryRunFlip {
  sourceId: number;
  qid: string;
  /** Where the cut leaves it in the pool without the change; null where that pool read nothing of it. */
  before: CutStanding | null;
  after: CutStanding | null;
  /** Leaves: in before, not after. Enters: the other way. */
  move: 'leaves' | 'enters';
  record: DryRunRecord | null;
}

const isIn = (standing: CutStanding | null | undefined) => standing?.standing === 'in';

/**
 * The places of one source the change moves across the cut, by item id: every
 * place read under either pool whose standing is in under one and not under
 * the other. A place no longer read under one pool (under the languages, the
 * readers a held place stays at) is out there.
 */
export function cutFlips(
  sourceId: number, before: ReadonlyMap<string, CutStanding>, after: ReadonlyMap<string, CutStanding>,
): Omit<DryRunFlip, 'record'>[] {
  const qids = [...new Set([...before.keys(), ...after.keys()])].sort();
  return qids.flatMap((qid) => {
    const was = before.get(qid) ?? null;
    const is = after.get(qid) ?? null;
    if (isIn(was) === isIn(is)) return [];
    return [{ sourceId, qid, before: was, after: is, move: isIn(was) ? 'leaves' as const : 'enters' as const }];
  });
}

/** A figure in words: a whole number with its thousands, a line to two places, a dash for none. */
function figure(value: unknown): string {
  if (typeof value !== 'number') return '–';
  return Number.isInteger(value) ? value.toLocaleString('en') : value.toLocaleString('en', { maximumFractionDigits: 2 });
}

/** The cut's reason in words: its code, and the tests it passed by. */
function reasonOf(standing: CutStanding | null): string {
  if (!standing) return 'not read';
  const by = standing.why.evidence.by;
  return Array.isArray(by) && by.length ? `${standing.why.code} by ${by.join(', ')}` : standing.why.code;
}

const evidenceOf = (standing: CutStanding | null): AdmissionEvidence => standing?.why.evidence ?? {};

/** A test's column: the place's own figure, and the line it was read at before and after. */
function testCell(flip: DryRunFlip, own: string, line: string): string {
  const was = evidenceOf(flip.before);
  const is = evidenceOf(flip.after);
  return `${figure(is[own] ?? was[own])} (${figure(was[line])} → ${figure(is[line])})`;
}

/** What the catalogue holds of the place, in words. */
function recordOf(record: DryRunRecord | null): string {
  if (!record) return 'no record';
  const tier = record.tier ? ` (${record.tier})` : '';
  return record.admission === 'refused' && record.code ? `refused${tier}: ${record.code}` : `${record.admission}${tier}`;
}

/**
 * A Markdown cell: no pipe or line break of a name breaks the table. A
 * backslash is escaped first, so one a name ends a word with cannot turn the
 * escape of the pipe after it back into a cell's edge.
 */
const cell = (text: string) => text.replace(/[\\|]/g, (char) => `\\${char}`).replace(/\s+/g, ' ');

const HEADER = [
  '| Kind | Place | Record | Move | Before | After | Neighbours | Editions (line) | Readers (line) | Guides (line) | Top by readers after |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
];

/** The table a pull request that adds or changes a kind's classes carries: one row per place the change moves. */
export function flipsTable(flips: readonly DryRunFlip[], kindName: (sourceId: number) => string, nameOf: (qid: string) => string): string[] {
  const top = nearbyTopKeys('readers');
  return [...HEADER, ...flips.map((flip) => {
    const is = evidenceOf(flip.after);
    const topName = typeof is[top.name] === 'string' ? `${is[top.name] as string} (${figure(is[top.value])})` : '–';
    return `| ${[
      kindName(flip.sourceId), `${flip.record?.name ?? nameOf(flip.qid)} (${flip.qid})`, recordOf(flip.record), flip.move,
      reasonOf(flip.before), reasonOf(flip.after),
      `${figure(evidenceOf(flip.before).neighbours)} → ${figure(is.neighbours)}`,
      testCell(flip, 'editions', 'editionsLine'), testCell(flip, 'readers', 'readersLine'), testCell(flip, 'guideEditions', 'guideLine'),
      topName,
    ].map(cell).join(' | ')} |`;
  })];
}

/**
 * The places that move, in two tables: those the catalogue holds a record of,
 * whose membership the next run changes, and those it holds none of, which the
 * kind's rule decides before any record is made.
 */
export function dryRunReport(flips: readonly DryRunFlip[], kindName: (sourceId: number) => string, nameOf: (qid: string) => string): string[] {
  const recorded = flips.filter((flip) => flip.record !== null);
  const unrecorded = flips.filter((flip) => flip.record === null);
  const count = (of: readonly DryRunFlip[], move: DryRunFlip['move']) => of.filter((flip) => flip.move === move).length;
  const lines = [
    `Records of other kinds: ${count(recorded, 'leaves')} leave, ${count(recorded, 'enters')} enter.`,
    '',
    ...(recorded.length ? flipsTable(recorded, kindName, nameOf) : ['None.']),
    '',
    `Places no record holds, which the kind's rule decides after the cut: ${count(unrecorded, 'leaves')} leave the cut, ${count(unrecorded, 'enters')} enter it.`,
  ];
  return unrecorded.length ? [...lines, '', ...flipsTable(unrecorded, kindName, nameOf)] : lines;
}
