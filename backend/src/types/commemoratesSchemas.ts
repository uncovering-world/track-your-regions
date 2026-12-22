/**
 * What a curator's list of whom or what a place commemorates may hold (#2144),
 * for the edit's body (`editExperienceBodySchema`). In a module of its own
 * because the barrel (`index.ts`) is at the size the development guide allows.
 */

import { z } from 'zod/v4';
import { tidyLabel } from '@tyr/shared/labels';
import { LAST_MARKER_YEAR, LIFE_ACTS, MAX_COMMEMORATED_SUBJECTS, MAX_SUBJECT_ROLE_LENGTH, tidyRole } from '@tyr/shared/commemorates';
import { COLUMN_WIDTHS } from '../db/schema.generated.js';
import {
  isWikipediaArticleUrl, normalizeStorableUrl, WIKIPEDIA_ARTICLE_MESSAGE,
} from './urlSafety.js';

/** The widths of a subject's row (`experience_subjects`): the label's is Wikidata's own limit on one. */
const WIDTHS = COLUMN_WIDTHS.experience_subjects;

/**
 * One subject, in the shape the runs store (`@tyr/shared/commemorates`): a
 * Wikidata item, its label as the card shows it, tidied as every stored name is
 * (`tidyLabel`), who they were in the words the search showed (#3363), and its
 * Wikipedia article or null. The article is a page of a Wikipedia edition or
 * nothing (`isWikipediaArticleUrl`), so no other host, protocol or page reaches
 * the card's link. A role, the form the
 * work shows it in (#2485), is stored as `tidyRole` keeps it, without "as" and
 * at most `MAX_SUBJECT_ROLE_LENGTH` characters; one left empty is no role, and
 * is stored as none (`curatorList`). Each is held to its column's width, so
 * an edit too long for the row is refused here rather than by the insert.
 */
const commemoratedSubjectSchema = z.strictObject({
  item: z.string().max(WIDTHS.item).regex(/^Q[1-9]\d*$/, 'A subject is a Wikidata item, Q followed by its number'),
  label: z.string().transform(tidyLabel).pipe(z.string().min(1).max(WIDTHS.label)),
  articleUrl: z.string().trim()
    .refine(isWikipediaArticleUrl, { message: WIKIPEDIA_ARTICLE_MESSAGE })
    .transform(normalizeStorableUrl)
    .pipe(z.string().max(WIDTHS.article_url))
    .nullable(),
  description: z.string().transform(tidyLabel).pipe(z.string().min(1).max(WIDTHS.description)).optional(),
  role: z.string().transform(tidyRole).pipe(z.string().max(MAX_SUBJECT_ROLE_LENGTH)).optional(),
});

const markerYearSchema = z.number().int().min(1).max(LAST_MARKER_YEAR);

/**
 * One whom a place commemorates: on a famous person's marker, also what they
 * did there, whether near it, and the years (ADR-0279, ADR-0280), as the curator says. Stored in the
 * order of a life, each act once (`lifeOf`). A year is of a life, so one sent without
 * `acts` is refused rather than dropped.
 */
const lifeSubjectSchema = commemoratedSubjectSchema.extend({
  acts: z.array(z.enum(LIFE_ACTS)).max(LIFE_ACTS.length).optional(),
  near: z.boolean().optional(),
  fromYear: markerYearSchema.optional(),
  untilYear: markerYearSchema.optional(),
}).refine(
  ({ acts, fromYear, untilYear }) => acts !== undefined || (fromYear === undefined && untilYear === undefined),
  { message: 'A year needs what the person did there', path: ['acts'] },
).refine(
  ({ fromYear, untilYear }) => fromYear === undefined || untilYear === undefined || fromYear <= untilYear,
  { message: 'The first year is after the last', path: ['untilYear'] },
);

/** A list whole, each item at most once. */
const listOf = <T extends z.ZodType<{ item: string }>>(subject: T) => z.array(subject).max(MAX_COMMEMORATED_SUBJECTS).refine(
  (subjects) => new Set(subjects.map(({ item }) => item)).size === subjects.length,
  { message: 'The same subject is named twice' },
);

/** What the card will name, an empty list included, which says the place commemorates nobody. */
export const commemoratesListSchema = listOf(lifeSubjectSchema);

/** The figures the work shows, an empty list included, which says it shows no named one. */
export const depictsListSchema = listOf(commemoratedSubjectSchema);

/** What a marker says, in its own language, as a curator read it off the stone: far longer than the map keeps. */
export const inscriptionSchema = z.string().trim().max(2000);
