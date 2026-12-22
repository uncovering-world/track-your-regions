/**
 * A monument's *Commemorates* line checked against its article (#3365,
 * ADR-0295). A line's subjects come from Wikidata's statements, English
 * Wikipedia's categories and the lead step, and each may name someone the
 * place is not for: the Vaillancourt Fountain in San Francisco is *named
 * after* Armand Vaillancourt, who made it. So the two models of the lead step
 * (`leadDedicationModels.ts`) are each asked once about the whole line, its
 * subjects numbered, whether the lead of the place's article says the place
 * commemorates them (`lineQuestion`), and a subject they refuse is no value of
 * the line (`droppedOf`):
 *
 * - a subject a statement or a category named, or a war was narrowed to, where
 *   one model says the text is for something else or the subject names nothing
 *   (`not_this`, `says_nothing`) and the other says so too or calls it too wide
 *   (`narrower`);
 * - the lead step's own pick where either model refuses it: both models named
 *   it, so one of them taking it back is enough.
 *
 * `narrower` alone and `silent` change nothing. What the line does without a
 * dropped subject is the reading's (`commemorates.ts`): it keeps the others,
 * and one left with nobody is read again as though its step had named nobody.
 *
 * The text is the lead in plain words cut to `LEAD_CHARS`, as the rules were
 * measured on. Nothing is asked about a place with no article, an article with
 * no lead or one a host refuses to a model, a line of more than `MOST_SUBJECTS`
 * subjects, or a line a curator wrote or confirmed (`LineCheck.settled`): those
 * lines are taken as read. A line whose lead could not be fetched, or that a
 * model gave no answer about, is unread, and the place's line stands as it is.
 *
 * An answer is kept per edition, article, set of subjects, model and question
 * with the revision it was read from (`lineCheckStore.ts`), so a model is
 * asked again only once the article or the line changed. A kept answer about
 * an earlier revision stands in for a call that failed. Once the AI spending
 * limit refuses a call, or a provider no longer serves a model, no more calls
 * are made in the run, the lead step's included (`LeadDedicationReader`), and
 * only kept answers are read. The check stops so too once it has asked
 * `LINE_CALLS_PER_RUN` questions, and the next run asks about the rest.
 */

import { sanitizePromptData, sanitizePromptText } from '../../ai/openaiShared.js';
import type { DedicationModel, StructuredQuestion } from '../../ai/leadDedicationModels.js';
import { lineInstructions } from '../../ai/lineCheckInstructions.js';
import { isModelUnavailable } from '../../ai/modelUnavailable.js';
import { AISpendingLimitReached } from '../../ai/spendingLimit.js';
import type { LineCheckTally } from '../types.js';
import type { CommemorationWiki } from './commemorates.js';
import type { LeadDedicationReader } from './leadDedication.js';

/** The version of the question, kept beside each answer: a change of its words, its verdicts or the text it is asked over raises it. */
export const LINE_QUESTION_VERSION = 1;

/** The most subjects a line may name and be asked about: the measured lines name ten or fewer. */
export const MOST_SUBJECTS = 10;

/** The most of a text a question carries, as measured; a lead is cut shorter before (`LEAD_CHARS`). */
const MOST_TEXT = 12_000;

/** How many lines are asked about at once, each of both models together. */
const CONCURRENT_LINES = 4;

/**
 * The most questions the check asks its two models in one run, together: about
 * 45 cents, at the 27 cents the 1,212 questions of the measured lines cost.
 * It holds whether or not an admin set an AI spending limit. A first pass of
 * Monuments & memorials asks about 1,300, a later one a few.
 */
export const LINE_CALLS_PER_RUN = 2_000;

/** What a model may say of one subject of a line. */
export const LINE_VERDICTS = ['fits', 'narrower', 'says_nothing', 'not_this', 'silent'] as const;
export type LineVerdict = (typeof LINE_VERDICTS)[number];

/** The answer's shape: one entry per numbered subject. */
const SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          number: { type: 'integer' },
          verdict: { type: 'string', enum: [...LINE_VERDICTS] },
          subject: { type: 'string' },
          evidence: { type: 'string' },
        },
        required: ['number', 'verdict', 'subject', 'evidence'],
        additionalProperties: false,
      },
    },
  },
  required: ['answers'],
  additionalProperties: false,
};

/** One subject of a line, as the question names it. */
export interface LineSubject {
  item: string;
  label: string;
}

/** The question about one line: the place, its subjects numbered in the line's order, and the lead, each fenced as data. */
export function lineQuestion(name: string, subjects: readonly LineSubject[], lead: string): StructuredQuestion {
  const numbered = subjects.map(({ label }, i) => `${i + 1}. <<<${sanitizePromptData(label)}>>>`).join('\n');
  return {
    system: lineInstructions(),
    user: `Place: <<<${sanitizePromptData(name)}>>>\nThe line says it commemorates:\n${numbered}\n\n`
      + `Text:\n<<<${sanitizePromptText(lead, MOST_TEXT)}>>>`,
    name: 'line_check',
    schema: SCHEMA,
  };
}

/** What a model answered of one subject: its verdict, whom the text is for instead, and the words that decide it. */
export interface SubjectAnswer {
  item: string;
  verdict: LineVerdict;
  subject: string;
  evidence: string;
}

/** The longest words kept of an answer: the question asks for 25 words of evidence. */
const MOST_WORDS = 500;
const words = (value: unknown): string => (typeof value === 'string' ? value.slice(0, MOST_WORDS) : '');

const isVerdict = (value: unknown): value is LineVerdict => LINE_VERDICTS.some((verdict) => verdict === value);

/** The entries of a parsed answer, or none where it is not in the asked shape. */
function entriesOf(answer: unknown): Record<string, unknown>[] {
  const entries: unknown = answer instanceof Object ? (answer as Record<string, unknown>).answers : null;
  return Array.isArray(entries) ? entries.filter((entry): entry is Record<string, unknown> => entry instanceof Object) : [];
}

/**
 * A model's answer about each subject of the line, in the line's order, or
 * null where it does not answer every one exactly once with a verdict of the
 * list: an answer about a part of the line is no answer to keep.
 */
export function answersOf(answer: unknown, subjects: readonly LineSubject[]): SubjectAnswer[] | null {
  const entries = entriesOf(answer);
  const out: SubjectAnswer[] = [];
  for (const [i, { item }] of subjects.entries()) {
    const [entry, ...again] = entries.filter(({ number }) => number === i + 1);
    if (!entry || again.length > 0 || !isVerdict(entry.verdict)) return null;
    out.push({ item, verdict: entry.verdict, subject: words(entry.subject), evidence: words(entry.evidence) });
  }
  return out;
}

/** Whether a verdict refuses the subject. */
const refuses = (verdict: LineVerdict): boolean => verdict === 'not_this' || verdict === 'says_nothing';

/**
 * Whether the models' verdicts on one subject drop it (ADR-0295 decisions 2
 * and 3): for the lead step's own pick (`picked`) one refusal; for any other
 * subject one refusal, and no other verdict but a refusal or `narrower`.
 */
export function drops(verdicts: readonly LineVerdict[], picked: boolean): boolean {
  if (!verdicts.some(refuses)) return false;
  return picked || (verdicts.length > 1 && verdicts.every((verdict) => refuses(verdict) || verdict === 'narrower'));
}

/** The subjects of a line the models' answers drop. */
export function droppedOf(subjects: readonly LineSubject[], answers: ReadonlyArray<readonly SubjectAnswer[]>, picked: boolean): Set<string> {
  const verdictsOn = (item: string) => answers.flatMap((ofModel) => ofModel.filter((one) => one.item === item).map((one) => one.verdict));
  return new Set(subjects.map(({ item }) => item).filter((item) => drops(verdictsOn(item), picked)));
}

/** A model's kept answer about a line, and the revision of the article it was read from. */
export interface KeptLineAnswer {
  revid: number;
  answers: SubjectAnswer[];
}

/** What a kept answer is an answer to: the article on its edition, the line's items, and the model asked. */
export interface LineAnswerKey {
  wiki: string;
  title: string;
  items: readonly string[];
  model: string;
}

/** Where the models' answers are kept (`lineCheckStore.ts`). */
export interface LineAnswerStore {
  /** The kept answers about these articles of `wiki` to this version of the question, by `lineKey`. */
  kept(wiki: string, titles: readonly string[]): Promise<Map<string, KeptLineAnswer>>;
  /** Keeps one answer, replacing the model's earlier one about the same article and line. */
  keep(key: LineAnswerKey, answer: KeptLineAnswer): Promise<void>;
}

/** A line's items in the order they are kept under: the same set in another order is the same line. */
export const keptItems = (items: readonly string[]): string[] => [...items].sort();

/** The key of a kept answer within one edition. */
export const lineKey = ({ title, items, model }: Omit<LineAnswerKey, 'wiki'>): string => JSON.stringify([title, keptItems(items), model]);

/** What a run checks its lines with, and what the check found so far. */
export interface LineCheck {
  /** The two models, and what stopped their calls this run. */
  reader: LeadDedicationReader;
  store: LineAnswerStore;
  /** The places whose line a curator wrote or confirmed (`curatorLines.ts`): theirs, and never asked about. */
  settled: ReadonlySet<string>;
  /** The subjects the check dropped, by place: no value of its line at any step. */
  dropped: Map<string, Set<string>>;
  /** The places whose line, as last read, both models answered about. */
  checked: Set<string>;
  /** The places whose line the check could not read this time. */
  unread: Set<string>;
  /** The questions asked so far, held to `LINE_CALLS_PER_RUN`. */
  calls: number;
  /** The run had asked its most, and left a line it would have asked about. */
  spent?: true;
}

/** A run's check before its first line. */
export const lineCheck = (reader: LeadDedicationReader, store: LineAnswerStore, settled: ReadonlySet<string>): LineCheck =>
  ({ reader, store, settled, dropped: new Map(), checked: new Set(), unread: new Set(), calls: 0 });

/** What the check came to, for the run's closing line. */
export const lineCheckTally = ({ checked, dropped, unread, reader, spent }: LineCheck): LineCheckTally => ({
  checked: checked.size, dropped: dropped.size, unread: unread.size,
  ...(reader.refused ? { limited: reader.refused.period } : {}), ...(spent ? { spent } : {}),
});

/** One place's line to check, with the article it is checked against. */
export interface LineToCheck {
  qid: string;
  name: string;
  title: string;
  subjects: readonly LineSubject[];
}

/** The edition the lines' articles are on: its sitelink key, and its host where it is not English. */
export interface LineEdition {
  wiki: string;
  host?: string;
}

/** What the check says of one line: the subjects it drops, or that it could not be read. */
export interface LineOutcome {
  read: boolean;
  dropped: ReadonlySet<string>;
}

const UNREAD: LineOutcome = { read: false, dropped: new Set() };

/** A line with the lead it is asked over. */
interface Asked extends LineToCheck {
  wiki: string;
  text: string;
  revid: number;
}

/** A model's kept answer about an earlier revision, standing in for one that did not come, or null; logged either way. */
function lastAnswer(asked: Asked, model: DedicationModel, kept: KeptLineAnswer | undefined, why: string): SubjectAnswer[] | null {
  const stands = kept ? `its answer about revision ${kept.revid} stands` : 'the line stays unread';
  console.warn(`[Commemorates] ${model.model} did not check the line of ${asked.title} (${asked.wiki}): ${why}; ${stands}`);
  return kept?.answers ?? null;
}

/** One model's answer about one line: kept where it holds the article's revision, otherwise asked and kept. */
async function answerOf(asked: Asked, model: DedicationModel, kept: ReadonlyMap<string, KeptLineAnswer>, check: LineCheck): Promise<SubjectAnswer[] | null> {
  const { reader, store } = check;
  const key: LineAnswerKey = { wiki: asked.wiki, title: asked.title, items: asked.subjects.map(({ item }) => item), model: model.model };
  const known = kept.get(lineKey(key));
  if (known?.revid === asked.revid) return known.answers;
  // Said once where it stopped (`checkLines`), not once a line.
  if (reader.refused || reader.unavailable) return known?.answers ?? null;
  if (check.calls >= LINE_CALLS_PER_RUN) {
    check.spent = true;
    return known?.answers ?? null;
  }
  check.calls++;
  let answer: unknown;
  try {
    answer = await model.ask(lineQuestion(asked.name, asked.subjects, asked.text));
  } catch (error) {
    if (reader.isCancelled?.()) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    if (error instanceof AISpendingLimitReached) reader.refused ??= error;
    if (isModelUnavailable(error)) reader.unavailable ??= { model: model.model, reason };
    return lastAnswer(asked, model, known, reason);
  }
  reader.answeredBy ??= new Set();
  reader.answeredBy.add(model.model);
  const answers = answersOf(answer, asked.subjects);
  if (!answers) return lastAnswer(asked, model, known, 'no readable answer');
  await store.keep(key, { revid: asked.revid, answers });
  return answers;
}

/** Both models' word on one line; unread where either gave none. */
async function outcomeOf(asked: Asked, picked: boolean, kept: ReadonlyMap<string, KeptLineAnswer>, check: LineCheck): Promise<LineOutcome> {
  // Both calls settle before a failure is passed on, so neither is left uncounted.
  const settled = await Promise.allSettled(check.reader.models.map((model) => answerOf(asked, model, kept, check)));
  const answers: SubjectAnswer[][] = [];
  for (const result of settled) {
    if (result.status === 'rejected') {
      if (check.reader.isCancelled?.()) throw result.reason;
      console.warn(`[Commemorates] the line of ${asked.title} (${asked.wiki}) was not checked: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      return UNREAD;
    }
    if (!result.value) return UNREAD;
    answers.push(result.value);
  }
  return { read: true, dropped: droppedOf(asked.subjects, answers, picked) };
}

/** Whether a line is one the check asks about (`LineCheck`, `MOST_SUBJECTS`). */
const isAsked = (line: LineToCheck, check: LineCheck): boolean =>
  !check.settled.has(line.qid) && line.subjects.length > 0 && line.subjects.length <= MOST_SUBJECTS;

/** The check's own record of one line's outcome, the last where a place's line was read again without what was dropped. */
function noted(qid: string, outcome: LineOutcome, check: LineCheck): void {
  const [to, from] = outcome.read ? [check.checked, check.unread] : [check.unread, check.checked];
  to.add(qid);
  from.delete(qid);
  if (!outcome.dropped.size) return;
  check.dropped.set(qid, new Set([...check.dropped.get(qid) ?? [], ...outcome.dropped]));
}

/**
 * What the check says of each line, by place, against the leads of its
 * articles on one edition: a line it does not ask about has no entry, is
 * taken as read and does not count as checked, whatever was said of an earlier
 * line of its place. `picked`: the lines are the lead step's own picks, which one
 * refusal drops. What it drops and leaves unread is added to `check`.
 */
export async function checkLines(
  lines: readonly LineToCheck[], edition: LineEdition, picked: boolean, wiki: Pick<CommemorationWiki, 'plainLeads'>, check: LineCheck,
): Promise<Map<string, LineOutcome>> {
  const out = new Map<string, LineOutcome>();
  const file = (qid: string, outcome: LineOutcome) => { out.set(qid, outcome); noted(qid, outcome, check); };
  for (const { qid } of lines) check.checked.delete(qid);
  const wanted = lines.filter((line) => isAsked(line, check));
  if (!wanted.length) return out;
  const titles = [...new Set(wanted.map((line) => line.title))];
  const leads = await wiki.plainLeads(titles, edition.host);
  const asked: Asked[] = [];
  for (const line of wanted) {
    const lead = leads.get(line.title);
    if (leads.failed.has(line.title) || (lead && lead.revid === null)) file(line.qid, UNREAD);
    else if (lead && lead.revid !== null) asked.push({ ...line, wiki: edition.wiki, text: lead.text, revid: lead.revid });
  }
  if (!asked.length) return out;
  const kept = await check.store.kept(edition.wiki, titles);
  const { reader } = check;
  const stoppedBefore = Boolean(reader.refused || reader.unavailable);
  let next = 0;
  const work = async () => {
    while (next < asked.length) {
      const one = asked[next++];
      // A cancelled run stops asking; what is left was not read.
      file(one.qid, reader.isCancelled?.() ? UNREAD : await outcomeOf(one, picked, kept, check));
    }
  };
  // Every worker settles before a failure is passed on, so the calls still in flight are counted in the usage logged.
  const settled = await Promise.allSettled(Array.from({ length: Math.min(CONCURRENT_LINES, asked.length) }, work));
  const failed = settled.find((result): result is PromiseRejectedResult => result.status === 'rejected');
  if (failed) throw failed.reason;
  const stopped = reader.refused?.reached ?? (reader.unavailable && `${reader.unavailable.model} is no longer served.`);
  if (stopped && !stoppedBefore) console.warn(`[Commemorates] ${stopped} No more lines are asked about, and ${check.unread.size} stay unread`);
  return out;
}
