/**
 * What a run offers, made into what it may write, before the diff as well as
 * the write that `experienceUpsert.ts` makes: a place's own website, a picture
 * the product may show, names as a person would type them, and the ids of the
 * statements its subjects were read from. Each is asked of every source here, so
 * no collector can be the one that forgot it.
 */

import { capitalizedName, tidyLabel } from '@tyr/shared/labels';
import { isWorldHeritageCentreUrl } from '@tyr/shared/links';
import { isCommonsPictureUrl } from '../../types/urlSafety.js';
import { statementId } from './statedDate.js';
import type { ExperienceUpsertParams } from './experienceUpsert.js';

/** The params a run sends, with every rule below applied. */
export function tidiedParams(params: ExperienceUpsertParams): ExperienceUpsertParams {
  return withOwnWebsite(withShowablePicture(withStatementIds(withTidyNames(params))));
}

/**
 * A place's own website, asked of every source in one place as the picture is
 * below: never the World Heritage Centre's page about it (#1851), which is
 * `unescoUrl` and UNESCO's run's to write. Wikidata gives some heritage items
 * that page as their official website (P856), and the card would show it twice.
 * The collectors take another of the item's websites where there is one.
 */
function withOwnWebsite(params: ExperienceUpsertParams): ExperienceUpsertParams {
  const website = params.metadata.website;
  if (typeof website !== 'string' || !isWorldHeritageCentreUrl(website)) return params;
  const metadata = { ...params.metadata };
  delete metadata.website;
  return { ...params, metadata };
}

/**
 * What a run may put in `image_url`, asked of every source in one place.
 *
 * A run writes this column through no request schema at all — the rule a
 * curator's edit is held to never sees it — which is how 1260 rows came to
 * carry `whc.unesco.org/document/<id>`, a picture the World Heritage Centre's
 * terms do not let this product show, stored because the source called the
 * field an image and nothing asked ([ADR-0043](../../../../docs/decisions/0043-a-picture-we-show-is-one-we-may-show.md),
 * #557). Here rather than in each collector, for the same reason the invalidation
 * rule sits with the writer (#679): every source writes pictures, and a check
 * copied into each is a check one of them will be missing.
 *
 * The rule is the run's, `isCommonsPictureUrl`, and not the wider one a curator's
 * edit is held to: a source's picture is a Commons file by construction, and the
 * only writer of a `/images/…` path is a person, so a run offering one is
 * refused here as a source that started answering with something else would be.
 *
 * The credit is not decided here. `creditToWrite` (`imageCredit.ts`), which
 * every collector goes through, already treats a picture the run may not write
 * as no picture — so an unclaimed row arrives with no credit for it, and a
 * *claimed* row arrives with the credit of the curator's own photograph, resent
 * on purpose. Deleting the key here would turn that resend into a removal the
 * change set reports on every run, for a photograph the row keeps; the
 * statement below re-applies a claimed picture's stored credit as well, so the
 * column cannot lose it whatever the params say.
 *
 * Refusing is deliberately quiet in the report and loud in the log: the run's
 * counters are about rows, and a row whose picture was refused is still a row
 * the source offered and the catalogue holds. What says it out loud is the
 * picture's absence on the card, which is the honest thing for a picture the
 * product may not draw.
 */
function withShowablePicture(params: ExperienceUpsertParams): ExperienceUpsertParams {
  if (!params.imageUrl || isCommonsPictureUrl(params.imageUrl)) return params;
  console.warn(
    `[Sync] Refused a picture for ${params.sourceId}/${params.externalId}: ${params.imageUrl}`,
  );
  return { ...params, imageUrl: null };
}

/**
 * The names a run offers, as a person would type them (`tidyLabel`, #835), the
 * place's own name starting with a capital (`capitalizedName`, ADR-0160):
 * Wikidata's English labels lowercase a common noun, *place de la Concorde*.
 *
 * Here rather than in each collector, for the reason the picture rule is: three
 * sources write a name, every one of them reads it off a label service that
 * passes runs of whitespace through, and a rule copied into each is a rule one
 * of them will be missing. The place's own name, every language of its local
 * names, and its makers' names are the strings a reader types into a filter.
 * Before the diff as well as the write, so a run compares tidied to tidied and
 * never reports a rename it only tidied.
 */
function withTidyNames(params: ExperienceUpsertParams): ExperienceUpsertParams {
  const nameLocal = Object.fromEntries(
    Object.entries(params.nameLocal).map(([language, name]) => [language, tidyLabel(name)]),
  );
  const makers = params.makers?.map(maker => ({ ...maker, label: tidyLabel(maker.label) }));
  return { ...params, name: capitalizedName(tidyLabel(params.name)), nameLocal, ...(makers ? { makers } : {}) };
}

/** A line with each subject's statement as the table holds it. */
function withIds<Line extends { subjects: Array<{ item: string; statement?: string }> } | null>(line: Line): Line {
  if (line === null) return line;
  const subjects = line.subjects.map((subject) => {
    if (subject.statement === undefined) return subject;
    const statement = statementId(subject.statement);
    if (statement === null) throw new Error(`The statement ${subject.item} was read from has no Wikidata statement's id: ${subject.statement}`);
    return { ...subject, statement };
  });
  return { ...line, subjects };
}

/**
 * The statements the subjects were read from, in the one shape
 * `experience_subjects` holds: an early statement's id begins with a lower-case
 * `q`, as `q9036$74CD6F98…`, by which Nikola Tesla died at the New Yorker Hotel.
 * An id of no such shape fails the record here: the table refuses it only on a line
 * that is written, and one held for a curator is filed as a proposal, which no CHECK reads.
 */
function withStatementIds(params: ExperienceUpsertParams): ExperienceUpsertParams {
  if (!params.subjects) return params;
  const { commemorates, depicts } = params.subjects;
  return { ...params, subjects: { ...params.subjects, commemorates: withIds(commemorates), depicts: withIds(depicts) } };
}
