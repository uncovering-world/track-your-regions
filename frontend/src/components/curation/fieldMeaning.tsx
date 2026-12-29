/**
 * What each curated fact means to a person, and what it means that it changed.
 *
 * A review card must not print the changeset's own names — `imageUrl`,
 * `heritage.danger`, `criterion_ii` — with the stored values under them, leaving the
 * curator to work out what any of it is. That is the wrong reader to leave it to: a
 * curator is a traveller with the right and the duty to say what the catalogue claims
 * about the world, and the row has to answer three questions before that is possible.
 * What is this fact, on the ground? What does it mean that it changed — an event in the
 * world, a correction in the source, a wrong match, or nothing at all? And what do
 * readers see today? (#570)
 *
 * So every field the changeset can name has a **label** (what the card prints), a **what**
 * and a **when it changes** (the definition behind the term), where the stored shape is
 * not how a person says it a **render** — as readers see it, wherever readers see it: the
 * In Danger badge is the badge — and for the fields whose change is itself an event a
 * one-line **change sentence** about *this* change, under the values.
 *
 * The vocabulary is the presentation half of #574: sixteen `metadata` keys across three
 * sources, the tag values, the language codes, and the columns. It lives on the client
 * today because the client is where the person is; the model half — a typed metadata the
 * adapters write into — is still open, and when it lands this table is what it will be
 * checked against. Measured on the live catalogue before writing (2026-08-30): the
 * examples in the definitions are its rows.
 */

import type { ReactNode } from 'react';
import { Chip, Link, Stack, Typography } from '@mui/material';
import { isEmptyValue } from '@tyr/shared/equality';
import { placeFieldUnseen } from '@tyr/shared/placeFields';
import {
  commemoratesOf, depictsOf, type CommemoratedSubject, type CommemorationVia,
} from '@tyr/shared/commemorates';
import type { ImageCredit } from '../../api/experiences';
import type { ChangedField } from '../../api/reviewQueue';
import { criterionLabel } from '../../utils/unescoCriteria';
import { inDangerLabel } from '../../utils/dangerLabel';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl, wikipediaTitleWords } from '../../utils/wikidataLinks';
import { creators } from '../../utils/creatorList';
import { makersSentence } from '../../utils/makerList';
import { typeVocabularyOf } from '../../utils/experienceTypes';
import { describeProposedMove } from '../../utils/moveDescription';
import { madeWords } from '../shared/periodWords';
import { dayWords } from '../shared/DayChoice';
import type { MadeDate } from '../../api/experiences';
import { spanText } from '../../utils/heritageWords';
import { extentLabel } from '../shared/ExtentLine';
import { SHAPE_CHOICES } from '../shared/PlaceShapeField';
import { markedLineParts } from '../shared/lifeWords';
import { PictureFact } from './PictureFact';
import { MoveFact } from './MoveFact';
import { CheckedWebsite } from './CheckedWebsite';
import { CriteriaChips } from './CriteriaChips';
import { heritagePage } from './HeritageArrival';
import { TEXT_CREDITS } from '@tyr/shared/textCredits';

/** One field of a proposal, as the queue carries it: the part of its `ChangedField` a rendering reads. */
export type ProposedField = Pick<ChangedField, 'field' | 'old' | 'new' | 'regionCrossings' | 'attributed'>;

/**
 * What a rendering or a change sentence may look at beyond its own two values.
 *
 * `proposed` is every field on the card's subject, because one field's meaning can hang
 * on another: a changed country *name* is a spelling correction unless the country
 * *codes* changed with it, and a picture's photographer is the credit row beside it. The
 * subject is the object, or one part of it — a part's rows are built in the part's own
 * context (`partGroups`), since a work's picture is not credited to the museum's
 * photographer. `inDanger` / `dangerSince` are the object as readers see it now, which
 * is what "readers see no badge today" is a claim about, and what the badge's own year
 * is read from; `imageCredit` is whose photograph readers see today, for a picture row
 * on a card that proposes no credit beside it.
 */
export interface ChangeContext {
  proposed: ReadonlyArray<ProposedField>;
  inDanger?: boolean;
  dangerSince?: number | null;
  imageCredit?: ImageCredit | null;
  /** The rows are a point's or a work's, not the place's own: a point's description is Wikidata's line. */
  part?: boolean;
  /** The place the card is about, which the website row asks whether a site still answers (#2165). */
  experienceId?: number;
  /** The place's name and the id its source knows it by, which a World Heritage value names its page with (#2648). */
  place?: { name: string; externalId: string };
  /** What the table the value stands in calls its two columns; absent on a place's own rows, *Now* and *Proposed*. */
  columns?: Record<FactSide, string>;
}

/** Which column of the table a value is rendered in: what readers see, or what is proposed. */
export type FactSide = 'before' | 'after';

export interface FieldMeaning {
  label: string;
  /** The fact on the ground. */
  what: string;
  /** What a change usually means, and what to check. */
  whenItChanges: string;
  /**
   * The value as a person says it, or as readers see it. Absent: text as itself, anything
   * else as JSON. The side is for a rendering that differs by column — a picture is
   * credited to the photographer of *that* side's picture — and absent where a caller
   * renders a value on its own.
   */
  render?: (value: unknown, context: ChangeContext, side?: FactSide) => ReactNode;
  /** One sentence about this change, for the fields whose change carries a meaning of its own. */
  describeChange?: (before: unknown, after: unknown, context: ChangeContext) => string | null;
  /** A way to look at the proposed value, on its own line under the sentence: a moved point's map. */
  door?: (before: unknown, after: unknown, context: ChangeContext) => ReactNode;
  /**
   * A change to this fact is an event in the world, not a rewording — the card sets the
   * sentence in the body's colour rather than the secondary one. `'replaced'` is an event only where a value stood before: the Wikidata item
   * arriving on a place that held none is the source's own id written down (ADR-0129), and
   * one item replaced by another may be a different object.
   */
  event?: true | 'replaced';
  /** No reader-facing surface shows this fact today, so publishing it changes nothing readers see. */
  unseen?: true;
}

function isAbsent(value: unknown): boolean {
  return value === null || value === undefined || value === ''
    || (Array.isArray(value) && value.length === 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

/**
 * A work's made date on a change row, in the one spelling every surface uses
 * (`madeWords`, #731): "16th century" above "1503", never a year that stands
 * for a century. A value that is not a date reads as nothing known.
 */
function renderMade(value: unknown): string {
  return (isRecord(value) && typeof value.year === 'number' ? madeWords(value as unknown as MadeDate) : null) ?? 'not known';
}

/**
 * Hectares with the unit a traveller thinks in beside them: the Rietveld Schröder House is
 * 0.0075 ha, which is 75 m²; the French Austral Lands are 166 million ha, which is 1.66
 * million km². Whether this is an afternoon or an expedition is the number's meaning.
 */
function areaLabel(value: unknown): string {
  if (typeof value !== 'number') return String(value ?? '');
  const ha = `${number.format(value)} ha`;
  if (value < 1) return `${ha} (${whole.format(value * 10_000)} m²)`;
  if (value >= 100) return `${ha} (${number.format(value / 100)} km²)`;
  return ha;
}


/** A day of a listing or a stay, as the change record files it: a year, or its month, or its day. */
interface FiledDay { year: number; month: number | null; day: number | null; statement?: string | null }
/** A listing or a stay as the change record files it (`heritageWrites.ts`). */
interface FiledPeriod { from: FiledDay | null; ended: boolean; until: FiledDay | null; ending?: string | null }

/** The periods a heritage row carries; none where the value is not a list of them. */
function periodsOf(value: unknown): FiledPeriod[] {
  return Array.isArray(value) ? value.filter((period): period is FiledPeriod => isRecord(period) && typeof period.ended === 'boolean') : [];
}

/** A site's listings as a person reads them, one a line: "2004 – 21 Jul 2021, removed". */
function listingLabel(value: unknown): ReactNode {
  const periods = periodsOf(value);
  if (periods.length === 0) return 'None';
  return <Lines lines={periods.map((period) => `${spanText(period)}${period.ending === 'delisted' ? ', removed' : ''}`)} />;
}

/**
 * A site's danger stays, one a line, the open one as the badge readers see. A
 * stay with no start year borrows the stored year only on the current value,
 * which is the stored one; the proposed value shows the year it states or none.
 */
function stayLabel(value: unknown, context: ChangeContext, side?: FactSide): ReactNode {
  const periods = periodsOf(value);
  if (periods.length === 0) return 'None';
  const open = periods.find((stay) => !stay.ended);
  const past = periods.filter((stay) => stay.ended).map(spanText);
  return (
    <Stack spacing={0.5} alignItems="flex-start">
      {open && <Chip size="small" color="error" label={inDangerLabel(open.from?.year ?? (side === 'before' ? context.dangerSince ?? null : null))} />}
      {past.length > 0 && <Lines lines={past} />}
    </Stack>
  );
}

/** A past stay arriving: the site's history, with the badge as readers see it either way. */
const historySentence = (open: boolean): string => (open
  ? 'Readers still see the In Danger badge. The stay goes into the site’s history.'
  : 'Readers see no In Danger badge either way. The stay goes into the site’s history.');

function Lines({ lines }: { lines: string[] }) {
  return <Stack component="span" spacing={0.25}>{lines.map((line) => <span key={line}>{line}</span>)}</Stack>;
}

/**
 * A proposed World Heritage value with the page it was read from beneath it:
 * the Wikidata item a period's statement names, or UNESCO's page about the
 * site (docs/tech/interface-writing.md, rule 10). Only under the proposal, and
 * only where the card names its place.
 */
function withHeritageFrom(shown: ReactNode, value: unknown, context: ChangeContext, side?: FactSide): ReactNode {
  if (side !== 'after' || !context.place) return shown;
  const page = heritagePage(context.place, periodsOf(value));
  const href = safeHref(page.href);
  return (
    <Stack spacing={0.5} alignItems="flex-start">
      {shown}
      {href
        ? <Link href={href} target="_blank" rel="noopener noreferrer" variant="caption">From {page.label}</Link>
        : <Typography variant="caption" color="text.secondary">From {page.label}</Typography>}
    </Stack>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} target="_blank" rel="noopener noreferrer nofollow" underline="hover">
      {children}
    </Link>
  );
}

/** A URL from the source: linked where it is one, shown as text where it is not. */
function urlLabel(value: unknown): ReactNode {
  if (typeof value !== 'string') return String(value ?? '');
  const href = safeHref(value);
  return href ? <ExternalLink href={href}>{value}</ExternalLink> : value;
}

/** A Wikipedia article by its title and, where it is not English, its language (#1964), linked to it. */
function articleLabel(value: unknown): ReactNode {
  if (typeof value !== 'string') return String(value ?? '');
  const href = safeHref(value);
  return href ? <ExternalLink href={href}>{wikipediaTitleWords(value)}</ExternalLink> : value;
}

/** An official website, with whether it still answers beside it (#2165); a part's row asks nothing. */
function websiteLabel(value: unknown, context: ChangeContext): ReactNode {
  const label = urlLabel(value);
  if (typeof value !== 'string' || !safeHref(value) || context.part) return label;
  return <CheckedWebsite experienceId={context.experienceId} url={value}>{label}</CheckedWebsite>;
}

/**
 * Whose photograph one side of a picture row shows.
 *
 * The credit row beside the picture, where the run filed one — its `old` is the
 * photographer readers see today and its `new` the proposed picture's. A card filed
 * before ADR-0039 carries the credit inside a whole `metadata` row, and is read out of it.
 *
 * Where no credit row was filed, the column readers see is credited to the card's own
 * stored credit, and the proposed picture to nobody. The absence of a row is not
 * evidence that the credit is unchanged: for a claimed picture the run resends the
 * stored credit rather than resolving the source's (`creditToWrite`, `imageCredit.ts`),
 * and for a work whose picture is in conflict it files no credit at all
 * (`creditChange`, `treasureWriter.ts`) — so a conflict card, which is about a claimed
 * field by definition, never carries one, and the only credit it knows is the current
 * picture's. Named nobody rather than that: a credit under the wrong picture names a
 * person for a photograph that is not theirs, which is worse than naming nobody.
 */
function creditFor(context: ChangeContext, side: FactSide): ImageCredit | null {
  for (const proposal of context.proposed) {
    const value = side === 'before' ? proposal.old : proposal.new;
    if (proposal.field === 'metadata.imageCredit') return isRecord(value) ? value as unknown as ImageCredit : null;
  }
  return side === 'before' ? context.imageCredit ?? null : null;
}

/** The picture on the other side of the row this one stands in, or null where the row only brings or removes one. */
function otherPicture(value: string, context: ChangeContext, side: FactSide): string | null {
  const row = context.proposed.find(({ field, ...sides }) =>
    (field === 'imageUrl' || field === 'image_url') && (side === 'before' ? sides.old : sides.new) === value);
  const beside = side === 'before' ? row?.new : row?.old;
  return typeof beside === 'string' && beside ? beside : null;
}

/**
 * A picture as readers would see it, credited to that side's photographer, named by its
 * file — and the address as text where it is not one, or where a caller renders the
 * value with no side to credit.
 */
function pictureFact(value: unknown, context: ChangeContext, side?: FactSide): ReactNode {
  if (typeof value !== 'string' || !side) return urlLabel(value);
  const across: FactSide = side === 'before' ? 'after' : 'before';
  const beside = otherPicture(value, context, side);
  return (
    <PictureFact
      url={value}
      credit={creditFor(context, side)}
      side={side}
      other={beside === null ? null : { url: beside, credit: creditFor(context, across) }}
      experienceId={context.experienceId}
      columns={context.columns}
    />
  );
}

function creditText(value: unknown): ReactNode {
  if (!isRecord(value)) return String(value ?? '');
  const author = typeof value.author === 'string' && value.author ? value.author : 'author not named';
  const license = typeof value.license === 'string' && value.license ? value.license : null;
  const terms = safeHref(typeof value.detailsUrl === 'string' ? value.detailsUrl : null);
  return (
    <>
      {author}
      {license && ` · ${license}`}
      {terms && <> · <ExternalLink href={terms}>terms</ExternalLink></>}
    </>
  );
}

function qidLabel(value: unknown): ReactNode {
  // Through safeHref although wikidataItemUrl only ever builds an https literal: the rule
  // is declared once, and `urlSafety.test.ts` reads every href in a module that carries
  // a stored link as going through it.
  const href = safeHref(wikidataItemUrl(value));
  return href ? <ExternalLink href={href}>{`${String(value)} (Wikidata)`}</ExternalLink> : String(value ?? '');
}

/**
 * Who named the subjects of whom a place commemorates (#2144): where each step
 * of the reading found them, or a curator who listed them by hand.
 */
const COMMEMORATION_SOURCE: Readonly<Record<CommemorationVia, string>> = {
  'commemorates': 'Read from Wikidata’s “commemorates” statement',
  'memorials-category': 'Read from English Wikipedia’s “Monuments and memorials to …” category of the place’s article, or a category of what a memorial concerns (“… related to X”, “X monuments and memorials”, “X memorials in …”), there a person or an event',
  'main-subject': 'Read from Wikidata’s “main subject”: a person or an event, or a holy figure a religious work shows',
  'named-after': 'Read from Wikidata’s “named after”, a person or an event',
  'statues-category': 'Read from English Wikipedia’s “Statues of …” category of the place’s article',
  'depicts': 'Read from Wikidata’s “depicts”, someone the work shows',
  'lead': 'Read from the lead of the place’s English Wikipedia article, where two language models both named the same linked article',
  'war-narrowed-by-event': 'Read as a war, narrowed to the place’s own significant event within it, as Wikidata names it',
  'war-narrowed-by-lead': 'Read as a war, narrowed to the battle, campaign or other event within it that the lead of the place’s English Wikipedia article links where it says what the place commemorates',
  'war-narrowed-to-person': 'Read as a war, narrowed to the one person the bust or statue shows: the one Wikidata says it depicts, or the one its name names and English Wikipedia knows as a person',
  'map-subject': 'Read from the marker on OpenStreetMap, whose inscription ties the place to their life',
  'life-house': 'Read from the house’s Wikipedia article, or from the person’s own places of birth, death, residence and work on Wikidata',
  'curator': 'Listed by a curator',
};

/** The subjects as the card's line names them: each linked to its article where it has one. */
function commemoratesLabel(value: unknown): ReactNode {
  // A curator's empty list is their word that the place commemorates nobody.
  return subjectsLabel(commemoratesOf(value)?.subjects) ?? 'nobody named';
}

/** The people and figures a work depicts, as its card's "Depicts" line names them (#2404, #2436). */
function depictsLabel(value: unknown): ReactNode {
  return subjectsLabel(depictsOf(value)?.subjects) ?? 'no figure named';
}

/** The subjects as the card words them: what each did at a marker (ADR-0279), each role after its figures (#2485). */
function subjectsLabel(subjects: readonly CommemoratedSubject[] | undefined): ReactNode {
  if (!subjects?.length) return null;
  return markedLineParts(subjects).map((part, i) => {
    if ('text' in part) return <span key={`text-${i}`}>{part.text}</span>;
    const href = safeHref(part.subject.articleUrl);
    return <span key={part.subject.item}>{href ? <ExternalLink href={href}>{part.subject.label}</ExternalLink> : part.subject.label}</span>;
  });
}

/** Who a proposal adds and drops, and where the proposed names were read. */
function describeCommemorates(before: unknown, after: unknown): string | null {
  return describeSubjects(commemoratesOf(before), commemoratesOf(after));
}

/** Which figures a proposal adds and drops, and where they were read. */
function describeDepicts(before: unknown, after: unknown): string | null {
  return describeSubjects(depictsOf(before), depictsOf(after));
}

function describeSubjects(was: { via: CommemorationVia; subjects: CommemoratedSubject[] } | null,
  is: typeof was): string | null {
  const names = (value: typeof was, others: typeof was) => (value?.subjects ?? [])
    .filter(subject => !(others?.subjects ?? []).some(other => other.item === subject.item)).map(subject => subject.label);
  const added = names(is, was);
  const removed = names(was, is);
  // A figure on both sides whose form changed (#2485): what it is shown as now.
  const recast = (is?.subjects ?? []).flatMap((subject) => {
    const before = was?.subjects.find(other => other.item === subject.item);
    if (!before || (before.role ?? '') === (subject.role ?? '')) return [];
    return [subject.role ? `${subject.label} as ${subject.role}` : `${subject.label}, no longer as ${before.role}`];
  });
  const parts = [];
  if (added.length) parts.push(`Added: ${added.join(', ')}.`);
  if (removed.length) parts.push(`Removed: ${removed.join(', ')}.`);
  if (recast.length) parts.push(`Shown now: ${recast.join(', ')}.`);
  if (is) parts.push(`${COMMEMORATION_SOURCE[is.via]}.`);
  return parts.length ? parts.join(' ') : null;
}

/** The credit ODbL asks for wherever OpenStreetMap's data is shown (ADR-0059 decision 3). */
const OSM_CREDIT = '© OpenStreetMap contributors';

/** The extent as the card says it (`ExtentLine`), off the area the change record carries. */
function extentValueLabel(value: unknown): string {
  return isRecord(value) && typeof value.areaKm2 === 'number' ? extentLabel(value.areaKm2) : 'none';
}

function coordinateLabel(value: unknown): string {
  if (!isRecord(value) || typeof value.lat !== 'number' || typeof value.lon !== 'number') {
    return value == null ? '' : JSON.stringify(value);
  }
  return `${value.lat.toFixed(4)}, ${value.lon.toFixed(4)}`;
}

/** `criterion_ii` → "Exchange of influences" (a criterion is never shown by its numeral), `in_danger` → "in danger"; the rest as words. */
export function tagLabel(tag: string): string {
  const criterion = /^criterion_([ivx]+)$/.exec(tag);
  if (criterion) return criterionLabel(criterion[1]);
  return tag.replace(/_/g, ' ');
}

function listLabel(value: unknown, item: (v: string) => string = v => v): string {
  if (!Array.isArray(value)) return String(value ?? '');
  return value.map(v => item(String(v))).join(', ');
}

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English', fr: 'French', es: 'Spanish', ar: 'Arabic', ru: 'Russian', zh: 'Chinese',
};

/** A language code as its name: the six UNESCO publishes in, and whatever else arrives. */
export function languageName(code: string): string {
  const known = LANGUAGE_NAMES[code.toLowerCase()];
  if (known) return known;
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

function setDifference(before: unknown, after: unknown): { added: string[]; removed: string[] } {
  const left = new Set(Array.isArray(before) ? before.map(String) : []);
  const right = new Set(Array.isArray(after) ? after.map(String) : []);
  return {
    added: [...right].filter(v => !left.has(v)),
    removed: [...left].filter(v => !right.has(v)),
  };
}

const SOURCE_LINK_CHANGE = 'A different URL is usually the source reorganising its site; the page is the same. '
  + 'Open it and check it is this place.';

/**
 * The vocabulary. Keyed by the changeset's own field names — a column, or `metadata.<key>`
 * for a fact inside the source's extra data.
 *
 * The change sentences are one line each and about *this* change, because they sit under
 * a value in a table a curator reads nineteen of at a sitting: the kind of change (new,
 * changed, removed) is already on the row, so a sentence never repeats it.
 */
const MEANINGS: Record<string, FieldMeaning> = {
  name: {
    label: 'name',
    what: 'The name readers see in lists and on the map.',
    whenItChanges: 'The source renamed or corrected it; readers see the new one everywhere.',
  },
  nameLocal: {
    label: 'name in other languages',
    what: 'The name in the source’s other languages — UNESCO publishes six: English, French, Spanish, Arabic, Russian and Chinese.',
    whenItChanges: 'Routine: a translation corrected or added.',
  },
  subtitle: {
    label: 'subtitle',
    what: 'The line under the name that says what the place is — Wikidata’s “museum in Saint Petersburg, Russia” — on every list row, card and hover card.',
    whenItChanges: 'The source rewrote it. Read both; a rewrite can drop what a curator added.',
  },
  description: {
    label: 'description',
    what: 'The paragraph a reader opens, under the subtitle: UNESCO’s text for a World Heritage site, or a curator’s.',
    whenItChanges: 'The source rewrote it. Read both; a rewrite can drop what a curator added.',
    // Only the UNESCO run proposes a description, so the new text is the World
    // Heritage Centre's, and the sentence carries its credit as the extent's
    // carries OpenStreetMap's: a tooltip is not visible without interaction
    // (ADR-0149, `DescriptionText`). A removal proposes no text to credit.
    describeChange: (_before, after, context) => (context.part || isEmptyValue(after)
      ? null
      : `The new text is ${TEXT_CREDITS.unesco.holder}'s, under ${TEXT_CREDITS.unesco.licence}.`),
  },
  // The fallback for a value no kind declares; a value from a kind's own vocabulary
  // is explained in that vocabulary's words by `meaningOf` (#814). Never "category":
  // that word is the chip beside the object's name — the kind — and this row is not it.
  type: {
    label: 'type',
    what: 'The type within its kind, in the kind’s own vocabulary — cultural, natural or mixed for a World Heritage site; sculpture, religious statue, equestrian statue, fountain, street art, clock, installation and land art or roadside giant for public art; memorial, arch, column, obelisk or monument for a monument; cathedral, church, chapel, baptistery, monastery, mosque, temple, shrine, synagogue, sacred mountain or holy site for a place of worship; pagoda, minaret, clock tower, bell tower, observation tower, fortified tower or tower for a tower; aqueduct, bridge, dam, inclined plane, boat lift, flight of locks, lock or tunnel for an engineering work; stairway, square, promenade or street for a square or a street. A museum has none.',
    whenItChanges: 'Reclassified by the source.',
  },
  tags: {
    label: 'tags',
    what: 'Labels the import derives from other facts on the row — the criteria, the danger listing, the type. Nothing on the site reads them.',
    whenItChanges: 'Repeats what the other rows say, in another form. Nothing readers see changes, and newer runs no longer ask.',
    render: value => listLabel(value, tagLabel),
    describeChange: (before, after) => {
      const { added, removed } = setDifference(before, after);
      const parts = [];
      if (added.length) parts.push(`Added: ${added.map(tagLabel).join(', ')}.`);
      if (removed.length) parts.push(`Removed: ${removed.map(tagLabel).join(', ')}.`);
      return parts.length ? `${parts.join(' ')} Nothing on the site reads tags.` : null;
    },
  },
  location: {
    label: 'coordinates',
    what: 'The point the source gives for the object — the pin readers see, and what decides which regions the object counts in.',
    whenItChanges: 'A move of a few metres is jitter. Kilometres can put the object in a different region or country: check the pin on the map before publishing.',
    render: value => coordinateLabel(value),
    // The proposed side opens the move on a map, under the sentence that says how far it goes.
    door: (before, after, context) => <MoveFact before={before} after={after} placeId={context.experienceId} />,
    event: true,
    // The one rule for a moved pin, shared with the correction dialog (`utils/moveDescription.ts`),
    // which also says when a proposed point is no move at all.
    describeChange: (before, after, context) => describeProposedMove(
      before, after, context?.proposed.find(f => f.field === 'location')?.regionCrossings,
    ),
  },
  boundary: {
    label: 'extent',
    what: 'The site’s outline on the map and the area on its card, as traced on OpenStreetMap. © OpenStreetMap contributors, under the ODbL licence.',
    whenItChanges: 'Somebody re-traced the polygon on OpenStreetMap, or another object now carries the tag the rule reads. Written past the gate: an outline is what somebody surveyed, not a claim about the place — look at the shape on the map if the area moved by much.',
    render: extentValueLabel,
    // The hash decided the change, not the area, so two tracings can read the
    // same in the card's units: say the outline moved rather than print a
    // change that looks like none. And the sentence carries the map's credit
    // itself: this row is OpenStreetMap's data on a screen that draws no map,
    // so no attribution corner stands in for it, and a tooltip is not
    // "visible without interaction" (ADR-0059 decision 3, `ExtentLine`).
    describeChange: (before, after) => {
      const [was, is] = [extentValueLabel(before), extentValueLabel(after)];
      const said = was === is
        ? `The outline was re-traced; the extent still reads ${is} — look at the shape on the map`
        : `Extent ${was} → ${is}`;
      return `${said} · ${OSM_CREDIT}.`;
    },
  },
  imageUrl: {
    label: 'picture',
    what: 'The picture readers see on the card.',
    whenItChanges: 'A different picture. Its credit changes with it and is answered with it: each side shows whose photograph it is.',
    render: pictureFact,
  },
  metadata: {
    label: 'source data',
    what: 'The source’s extra facts about the object, each by name.',
    whenItChanges: 'Each name that moved has its own row; the ones that did not are not shown.',
  },

  // UNESCO World Heritage Sites (#2648): what the List says of a site, on its membership.
  // Each value is named with the page it was read from (`heritageFrom`).
  'heritage.listing': {
    label: 'on the List',
    what: 'The years the site was on the World Heritage List.',
    whenItChanges: 'The start never moves. An end comes only when the Committee removes it.',
    render: (value, context, side) => withHeritageFrom(listingLabel(value), value, context, side),
    event: true,
    describeChange: (before, after) => {
      const was = periodsOf(before); const now = periodsOf(after);
      const wasStart = was[0]?.from?.year; const nowStart = now[0]?.from?.year;
      if (was.length > 0 && wasStart !== undefined && nowStart !== undefined && wasStart !== nowStart) {
        return 'A listing year does not move. Check the source page before you publish.';
      }
      if (was.at(-1)?.ended && now.at(-1) && !now.at(-1)?.ended) return 'Back on the List. Readers see it in the country’s list again.';
      if (now.at(-1)?.ended && !was.at(-1)?.ended) return 'Removed from the List. Readers see it under “No longer listed”.';
      return was.length === 0 && nowStart !== undefined ? `Inscribed in ${dayWords({ year: nowStart, month: null, day: null })}.` : null;
    },
  },
  'heritage.danger': {
    label: 'Danger List stays',
    what: 'When the site was on the List of World Heritage in Danger.',
    whenItChanges: 'A stay still open puts the In Danger badge on the site.',
    render: (value, context, side) => withHeritageFrom(stayLabel(value, context, side), value, context, side),
    event: true,
    describeChange: (before, after, context) => {
      const wasOpen = periodsOf(before).some((stay) => !stay.ended);
      const open = periodsOf(after).find((stay) => !stay.ended);
      if (open && !wasOpen) {
        // What readers see is a claim about the object, made only where the card
        // carries it: every queue kind does, through `withDangerFields`, but a
        // context built without it must not turn "unknown" into "no badge".
        if (context.inDanger === true) return 'Readers already see the In Danger badge. Publishing changes nothing here.';
        const year = open.from?.year ?? null;
        if (context.inDanger === false) {
          return year ? `In danger since ${year}. Publishing adds the In Danger badge.` : 'Publishing adds the In Danger badge.';
        }
        return year ? `In danger since ${year}.` : 'UNESCO’s list now names it as in danger.';
      }
      if (wasOpen && !open) return 'Off the Danger List. Publishing takes the In Danger badge away.';
      return periodsOf(after).length > periodsOf(before).length ? historySentence(open !== undefined) : null;
    },
  },
  'heritage.criteria': {
    label: 'inscription criteria',
    what: 'Why UNESCO listed the site: six cultural reasons, four natural.',
    whenItChanges: 'Criteria change only when a site is extended or renominated.',
    render: (value, context, side) => withHeritageFrom(
      Array.isArray(value) ? <CriteriaChips criteria={value.map(String)} /> : String(value ?? ''), null, context, side,
    ),
    describeChange: (before) => (isAbsent(before)
      ? 'Readers see no criteria for this site today.'
      : 'Criteria rarely change, so this is likely a correction in UNESCO’s data.'),
  },
  'heritage.area': {
    label: 'area',
    what: 'The listed site in hectares, without its buffer zone.',
    whenItChanges: 'A jump is a new boundary or a correction. Readers don’t see the area.',
    render: (value, context, side) => withHeritageFrom(areaLabel(value), null, context, side),
    describeChange: (before, after) => {
      if (typeof before !== 'number' || typeof after !== 'number' || before <= 0) return null;
      const ratio = after / before;
      if (ratio >= 1.5 || ratio <= 1 / 1.5) {
        const factor = ratio >= 1 ? ratio : 1 / ratio;
        return `Boundary ${ratio >= 1 ? 'grew' : 'shrank'} ×${number.format(factor)}. An extension, or a correction.`;
      }
      return 'Re-measured. Same boundary.';
    },
  },
  'metadata.website': {
    label: 'official website',
    what: 'The place’s own website, as Wikidata states it — where a traveller finds opening hours and tickets.',
    whenItChanges: SOURCE_LINK_CHANGE,
    render: websiteLabel,
  },
  'metadata.inscription': {
    label: 'inscription',
    what: 'What the plaque or stone says, in its own language, as OpenStreetMap writes it. Its card quotes it.',
    whenItChanges: 'A mapper corrected the text, or the marker itself was replaced. Check it against a photograph of the marker.',
  },
  'metadata.unescoUrl': {
    label: 'UNESCO page',
    what: 'The World Heritage Centre’s page about the site, on whc.unesco.org, where the official description, maps and documents are.',
    whenItChanges: SOURCE_LINK_CHANGE,
    render: urlLabel,
  },
  'subjects.commemorates': {
    label: 'commemorates',
    what: 'Whom or what the place was raised to commemorate, each name linked to its Wikipedia article. Read first from Wikidata and English Wikipedia’s categories, then the main subject, the namesake and the person a statue depicts. Last, two language models must name the same person, event or group linked in the article’s opening.',
    whenItChanges: 'Check each name against the place when one is added or dropped on Wikidata, in a category or in the article’s opening. A namesake can be the pope who paid for a fountain, and a statue can show someone it was not raised to. A memorial to victims can be given their cause, such as Terrorism, instead of the victims.',
    render: commemoratesLabel,
    describeChange: describeCommemorates,
  },
  'subjects.depicts': {
    label: 'depicts',
    what: 'The people and figures a work shows: the line “Depicts: …” on its card. The Republic Monument shows its five founders, Christ the Redeemer shows Jesus Christ. Read from Wikidata’s “depicts”, and for a holy figure also from its main subject or a “Statues of …” category.',
    whenItChanges: 'A figure added or dropped on Wikidata or in a category. Check that the work shows it, and that it is not a patron saint the place is only named after.',
    render: depictsLabel,
    describeChange: describeDepicts,
  },
  'metadata.wikipediaUrl': {
    label: 'Wikipedia',
    what: 'The Wikipedia article the source matched to the object. It is in English where the item has an English article, and otherwise in a language the item links.',
    whenItChanges: 'A different article can be a rename — or a different subject. Open it and check it is this place.',
    render: articleLabel,
  },
  'metadata.imageCredit': {
    label: 'picture credit',
    what: 'Whose photograph the catalogue shows, and under what terms. The licence asks one thing: that the author is named wherever the picture appears.',
    whenItChanges: 'A credit arriving for the first time is the catalogue starting to meet that term. A row of its own means the picture is not being replaced: Wikimedia Commons now names the author or the licence of the same file differently. A credit that changes with its picture is shown under the picture, in the picture row.',
    render: creditText,
    describeChange: (before, after) => {
      if (isAbsent(before)) return 'Readers see the picture uncredited today.';
      const of = (v: unknown, key: string) => (isRecord(v) ? v[key] ?? null : null);
      // The file page is the file's identity: the same page under another name
      // is Commons correcting its record, a different page is another photograph.
      if (of(before, 'detailsUrl') !== of(after, 'detailsUrl')) {
        return 'The credit of a different file — check the picture readers see is the one it is for.';
      }
      if (of(before, 'author') !== of(after, 'author')) return 'The same file: Wikimedia Commons names its author differently now.';
      return null;
    },
  },

  found_at: {
    label: 'found at',
    what: 'Where the object was dug up (Wikidata’s P189), which is a fact about the thing rather than about the room it is shown in: the Rosetta Stone is a British Museum object and a Fort Julien one.',
    whenItChanges: 'A different place usually means the source corrected a discovery site, or matched the object to a better-documented one. Where it goes away, Wikidata no longer records one — the object is unchanged, the card simply stops naming the ground.',
    render: (value) => (isRecord(value) && typeof value.label === 'string' ? value.label : null),
  },

  // Art Museums, Public art, Monuments & memorials, Places of worship
  'metadata.wikidataQid': {
    label: 'Wikidata item',
    what: 'The object’s identifier on Wikidata, which is where this source reads it from.',
    whenItChanges: 'An item appearing where there was none is the one this source knows the object by. A different item means this row now points at a different object, or Wikidata merged two records. Check the name and the pin before publishing.',
    render: qidLabel,
    event: 'replaced',
    describeChange: before => (isEmptyValue(before)
      ? 'The Wikidata item this source knows the object by.'
      : 'A different Wikidata item — check the name and the pin.'),
  },
  'metadata.artworkCount': {
    label: 'works placed',
    what: 'How many works the last run hung in this museum — the run’s own bookkeeping.',
    whenItChanges: 'Never a question: the run writes it without asking.',
  },
  'metadata.totalArtworkSitelinks': {
    label: 'fame total',
    what: 'The sum of those works’ Wikipedia language editions — the run’s ranking input.',
    whenItChanges: 'Never a question: the run writes it without asking.',
  },
  makers: {
    label: 'makers',
    what: 'Who made the place and the part each played: made by, architect, engineer, cast by. Read from Wikidata’s “creator” and “architect”. The Arc de Triomphe has four architects; the Lincoln Memorial was made by Daniel Chester French to Henry Bacon’s design.',
    whenItChanges: 'A maker added or dropped on Wikidata, or given another role. Check that a foundry is not named as the maker: Rodin made The Thinker, and the foundry only cast this copy. “(attributed)” marks a maker Wikidata is not sure of.',
    render: value => makersSentence(value) ?? 'nobody recorded',
  },
  // A curator's choice of what the place is on the map, from the curate dialog (#2652).
  shape: {
    label: 'on the map',
    what: 'What the place is on the map: a point, an area, a line, or shown by its parts. The kind’s rule sets it from the type: Naqsh-e Jahan Square is an area, and the Øresund Bridge a line. A curator’s choice replaces it.',
    whenItChanges: 'A curator chose another shape. No run moves it back.',
    render: value => SHAPE_CHOICES.find(choice => choice.value === value)?.label ?? String(value),
  },
  'metadata.sitelinksCount': {
    label: 'language editions',
    what: 'How many Wikipedia language editions have an article — the source’s measure of fame, and how the import ranks what to include.',
    whenItChanges: 'Moves whenever anyone anywhere adds a translation. Not a fact about the object, and no longer a question: newer runs write it without asking.',
  },

  // A work inside a museum, and a place inside a serial site (contentsChangeSet.ts)
  artists: {
    label: 'attribution',
    what: 'Everyone Wikidata records as having made the work. Most have one maker and a minority have several: Morning in a Pine Forest is Shishkin’s forest and Savitsky’s bears. “Attributed” marks a maker Wikidata is not sure of.',
    whenItChanges: 'An attribution changed on Wikidata: research, or a fix. A name added or dropped, since restating the same people in another order is not reported. Check the work’s page if a name is unfamiliar.',
    render: (value, context, side) => {
      const marks = context.proposed.find(change => change.field === 'artists')?.attributed;
      const attributed = side === 'before' ? marks?.old : marks?.new;
      return (Array.isArray(value) ? creators(value.map(String), attributed) : null) ?? 'nobody recorded';
    },
  },
  made: {
    label: 'made',
    what: 'When the work was made, from Wikidata’s “inception”, as precisely as it states it. That is a year, a decade or a century, with “about” where it says so.',
    whenItChanges: 'Dates get corrected on Wikidata. A change of a few years is routine, and so is a century narrowed to a year. A change of centuries is a different work.',
    render: renderMade,
  },
  // When a work was at the place (#2622): its link's periods, answered as one field.
  periods: {
    label: 'dates here',
    what: 'When the work was at this place, read from Wikidata’s location and collection statements and their dates. A work that left is listed under “No longer here”.',
    whenItChanges: 'A statement gained an end, or a later one names somewhere else: the work moved, was stolen or went missing. A loan away and back is not a departure.',
  },
  image_url: {
    label: 'picture',
    what: 'The picture readers see for the work.',
    whenItChanges: 'A different picture on Wikimedia Commons. Its credit is answered with it: each side shows whose photograph it is.',
    render: pictureFact,
  },  copy_image_url: {
    label: 'picture of this copy',
    what: 'The picture of this museum’s own impression of a print, or its own cast. No other museum shows it.',
    whenItChanges: 'A curator chose another, or said that this museum has none and shows the one all museums share.',
    render: pictureFact,
  },
};

/** A stored key as words: `totalArtworkSitelinks` → "total artwork sitelinks". */
function humaniseKey(key: string): string {
  const spaced = key.replace(/([a-z])([A-Z])/g, '$1 $2');
  return spaced === key ? key : spaced.toLowerCase();
}

/**
 * A field nobody has described yet. Named as words rather than as camelCase, and honest
 * about the rest: a definition that guessed would be worse than one that says it does not
 * know.
 */
function unknownMeaning(label: string): FieldMeaning {
  return {
    label,
    what: 'Extra data from the source, stored under this name. Nothing on the site reads it by name today.',
    whenItChanges: 'The source changed it. Readers see nothing different.',
  };
}

/**
 * The meaning of a field the changeset names: a column, `metadata.<key>`, or
 * `nameLocal.<lang>`.
 *
 * The language arm is what keeps a run's own row reading the way the card's used
 * to. A run records each local name that differs on its own since #728, so the
 * card no longer splits a language map itself — the row arrives named
 * `nameLocal.ko` and must still say *name in Korean*, which is the vocabulary
 * `keyMeaningOf` already holds. Without it a real fact would fall through to
 * "extra data from the source".
 */
export function meaningOf(field: string, ...samples: unknown[]): FieldMeaning {
  // A type is explained in the words of the vocabulary its value is from — a
  // monument in public art's, a natural site in World Heritage's — because the
  // vocabularies are closed per kind, and one sentence for all of them read as
  // UNESCO's on a monument's card (#814). The first sample from a vocabulary
  // says which: the proposed value, or the stored one where the proposal clears
  // the field and proposes nothing to read it from.
  if (field === 'type') {
    const vocabulary = samples.map(typeVocabularyOf).find(found => found !== null);
    if (vocabulary) return { ...MEANINGS.type, what: vocabulary.what, whenItChanges: vocabulary.whenItChanges };
  }
  const known = MEANINGS[field];
  // Whether readers see a field is its mark (`@tyr/shared/placeFields`), the
  // one the gate passes an unseen rewrite by: a card must not say "nothing
  // readers see changes" from the *kind* of a change, since a picture arriving
  // is a fact appearing, and readers see it.
  if (known) return placeFieldUnseen(field) ? { ...known, unseen: true } : known;
  if (field.startsWith('nameLocal.')) {
    return keyMeaningOf('nameLocal', field.slice('nameLocal.'.length));
  }
  const key = field.startsWith('metadata.') ? field.slice('metadata.'.length) : field;
  // A key nobody has described is a key nothing shows, which is what its definition says.
  return { ...unknownMeaning(humaniseKey(key)), unseen: true };
}

/**
 * The meaning of one named part inside an object field: a language in the local-names
 * map, which a run files as `nameLocal.<lang>` (#728), or a key of any other object value.
 */
export function keyMeaningOf(field: string, key: string): FieldMeaning {
  if (field === 'nameLocal') {
    const language = languageName(key);
    return {
      label: `name in ${language}`,
      what: `The name in ${language}, as the source publishes it.`,
      whenItChanges: 'Routine: a translation corrected or added.',
      ...(placeFieldUnseen(`nameLocal.${key}`) ? { unseen: true } : {}),
    };
  }
  return unknownMeaning(humaniseKey(key));
}

/** The field's name as a person says it — what the card prints. */
export function fieldLabel(field: string): string {
  return meaningOf(field).label;
}
