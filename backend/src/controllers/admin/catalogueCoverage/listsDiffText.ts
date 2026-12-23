/**
 * The difference of two states in Markdown (#3459), as it stands in a pull request's description
 * under *What it did to the lists*: the counts that moved, then every loss and every gain by name.
 */
import { table } from '../../../services/goldStandard/compare/report.js';
import type { GoldMove, GoldShare, ListsDiff, Move, OutsideRow, RowMoves, Share, ValueChange } from './listsDiff.js';
import type { ListsState, StateOrigin } from './listsState.js';

/** How many lines of one list stand in a description; the whole report names them all. */
export const CUT = 20;

const OUTCOMES = ['agree', 'differ', 'only in the gold', 'only in the catalogue', 'review'];

function cutTable(header: string[], rows: string[][], limit: number): string[] {
  const more = rows.length - limit;
  return [table(header, rows.slice(0, limit)), ...(more > 0 ? ['', `And ${more} more in the whole report.`] : []), ''];
}

const shareRows = (shares: Share[]) => shares.map(({ name, entries, before, after }) => [name, String(entries), String(before), String(after)]);

function goldRows(shares: GoldShare[]): string[][] {
  const said = (share: GoldShare, outcome: string) => {
    const [before, after] = [share.before[outcome] ?? 0, share.after[outcome] ?? 0];
    return before === after ? String(after) : `${before} → ${after}`;
  };
  return shares.map(share => [share.city, share.field, ...OUTCOMES.map(outcome => said(share, outcome))]);
}

/** A loss has a word from the author: the cell is left for it. */
const lossRows = (moves: Move[]) => moves.map(({ name, list, sitelinks, to, why }) => [name, list, String(sitelinks ?? '—'), why ? `${to}: ${why}` : to, '']);
const gainRows = (moves: Move[]) => moves.map(({ name, list, sitelinks, from }) => [name, list, String(sitelinks ?? '—'), from]);
const statementRows = (moves: GoldMove[]) => moves.map(({ city, subject, field, from, to, gold, was, is }) =>
  [`${city}/${subject}`, field, `${from} → ${to}`, gold, was === is ? is : `${was} → ${is}`]);

/** A digest says only that the value is another one. */
const DIGESTS = ['regions', 'dates', 'wholes'];
const changeWords = ({ field, from, to }: ValueChange) => (DIGESTS.includes(field) ? `other ${field}` : `${field} ${from ?? 'none'} → ${to ?? 'none'}`);

function outsideLine(words: string, rows: OutsideRow[], limit: number): string {
  if (rows.length === 0) return `- **${words}:** none.`;
  const said = rows.slice(0, limit).map(({ name, kind, changes }) => `${name} (${[kind, ...changes.map(changeWords)].join('; ')})`);
  const more = rows.length > limit ? `, and ${rows.length - limit} more` : '';
  return `- **${words}:** ${rows.length}. ${said.join('; ')}${more}.`;
}

const originLine = (word: string, { at, commit, database, lastRun, wikidata }: StateOrigin) =>
  `${word}: ${at.slice(0, 16).replace('T', ' ')} UTC, commit ${commit}, database \`${database}\` after run ${lastRun ?? 'none'}, Wikidata of ${wikidata ?? 'no copy'}`;

/** What the lists do not speak for, and what was compared and stayed. */
function restLines(diff: ListsDiff): string[] {
  const { kinds, regions, gold } = diff.still;
  return [
    `Compared and unmoved: the tops of ${kinds} kinds, the surveys of ${regions} regions, ${gold} fields of the gold's cities.`,
    ...(diff.unlisted.length > 0 ? ['', `With no list of tops, so not compared by one: ${diff.unlisted.join(', ')}.`] : []),
  ];
}

/** What the reader has to know before the first number: the data moved too, and which entries were not compared. */
function otherDataLines(before: ListsState, after: ListsState, apart: string[], limit: number): string[] {
  const others = before.origin.wikidata === after.origin.wikidata ? [] : ['The two states stand on other copies of Wikidata: what moved may be the data\'s doing.', ''];
  if (apart.length === 0) return others;
  const more = apart.length > limit ? `, and ${apart.length - limit} more` : '';
  return [...others, `Not compared, since the lists do not ask it alike: ${apart.slice(0, limit).join(', ')}${more}.`, ''];
}

const rowsOf = ({ entered, left, changed }: RowMoves) => [entered, left, changed];

export function movedNothing(diff: ListsDiff): boolean {
  return [diff.kinds, diff.regions, diff.gold, ...rowsOf(diff.outside), ...rowsOf(diff.listed)].every(list => list.length === 0);
}

export function renderListsDiff(diff: ListsDiff, before: ListsState, after: ListsState, whole = false): string {
  const limit = whole ? Number.POSITIVE_INFINITY : CUT;
  const named = whole ? limit : 5;
  const block = (title: string, header: string[], rows: string[][], size = limit) => (rows.length === 0 ? [] : [`**${title}**`, '', ...cutTable(header, rows, size)]);
  const statement = ['subject', 'field', 'outcome', 'the gold says', 'the catalogue says'];
  const all = Number.POSITIVE_INFINITY;
  return [
    originLine('Before', before.origin), '', originLine('After', after.origin), '', `Read with \`${after.origin.command}\`.`, '',
    ...otherDataLines(before, after, diff.apart, named),
    ...(movedNothing(diff) ? ['Nothing moved.', ''] : []),
    ...block('Tops of a kind that a reader is offered', ['kind', 'entries', 'before', 'after'], shareRows(diff.kinds), all),
    ...block('Of what a survey demands of a region', ['region', 'entries', 'before', 'after'], shareRows(diff.regions), all),
    ...block('The gold standard, on the fields that moved', ['city', 'field', ...OUTCOMES], goldRows(diff.gold)),
    ...block('Lost', ['entry', 'list', 'sitelinks', 'now', 'meant, or a defect'], lossRows(diff.lost)),
    ...block('Gained', ['entry', 'list', 'sitelinks', 'was'], gainRows(diff.gained)),
    ...block('Ceased to agree with the gold', statement, statementRows(diff.goldLost)),
    ...block('Came to agree with the gold', statement, statementRows(diff.goldGained)),
    ...block('Disagrees with the gold in another way, or by another value', statement, statementRows(diff.goldOther)),
    ...(movedNothing(diff) ? [] : [
      '**Beside the lists**', '',
      outsideLine('Entered', diff.outside.entered, named),
      outsideLine('Left', diff.outside.left, named),
      outsideLine('Show another value', diff.outside.changed, named),
      '',
      '**The places and works the lists name, kind by kind**', '',
      outsideLine('Entered', diff.listed.entered, named),
      outsideLine('Left', diff.listed.left, named),
      outsideLine('Show another value', diff.listed.changed, named),
      '',
    ]),
    ...restLines(diff), '',
  ].join('\n');
}
