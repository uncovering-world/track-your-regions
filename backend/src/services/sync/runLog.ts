/**
 * The run's log row, from the changeset it carries to the status it is closed
 * with — on a run that finished and on one that failed or was cancelled.
 *
 * The orchestrator decides *when* each of these happens, because the order is
 * the contract: the changeset is recorded before the row is closed, and the
 * verdict is set before anything that can reject. This module holds *what*
 * each step writes.
 */

import { updateSyncLog, type SyncLogStats } from './syncUtils.js';
import { sentenceFor } from '../../api/readerFacingError.js';
import { recordSyncChanges, type ChangeRecord } from './changeRecorder.js';
import { CHANGESET_LOST_MARKER } from './syncLogMarkers.js';
import type { SyncServiceConfig } from './syncContract.js';
import type { SyncProgress, RunVerdict, ErrorDetail, PinTally, VisitQuestionTally, KeptGatherNote, LifeHomesTally, PartYearsTally, LifeMarkersTally, AddressTally, ArticleYearsTally, LineCheckTally, PlacePhotosTally, TimeProposalTally } from './types.js';

/**
 * Persist the per-object changeset, or leave a marker saying it was lost.
 *
 * Recorded before the log is closed, but never at the cost of closing it: a
 * failed insert here must not leave the run at 'running', which nothing but
 * the next backend start would then clear.
 */
export async function recordChangesetOrMark(
  changes: ChangeRecord[],
  errorDetails: ErrorDetail[],
  progress: SyncProgress,
  logPrefix: string,
): Promise<boolean> {
  try {
    await recordSyncChanges(changes);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errorDetails.push({ ...CHANGESET_LOST_MARKER, error: `Failed to record changeset: ${msg}` });
    progress.errors++;
    console.error('%s Failed to record changeset:', logPrefix, msg);
    return false;
  }
}

/**
 * The status a finished run's log row carries.
 *
 * Two different things are called `partial`. Either goes to the log row and
 * stops there; the run itself still reached `complete`, which is why the
 * orchestrator maps everything that is not `failed` onto it:
 *
 * - some items errored.
 * - a guard left the catalogue as it was with no item
 *   having errored at all: the collector saw too little of the contents it
 *   holds to say what left (the withdrawal reason, ADR-0044), or the admission
 *   sweep refused a run that admitted nothing or under half what the last one
 *   did, so the places the kind's rule would delist stayed admitted (ADR-0024,
 *   #751). The "Withdrawals skipped" or "Admission sweep skipped" line on the
 *   run card is what tells this one from the other at the chip. A
 *   model the provider no longer serves (#3086) is the same kind: no item
 *   errored, and a step read nothing, which the closing line names.
 *
 * Both surface as the same chip, so the distinction lives only here.
 */
export function computeFinalStatus(
  progress: SyncProgress,
  skipped: Pick<GuardSkips, 'withdrawal' | 'admissionSweep'>,
): 'success' | 'partial' | 'failed' {
  // A run that saw too little to say what left is not a success, whatever its
  // items did: the catalogue is correct, and the source's departures are
  // unrecorded (ADR-0044). Run 42 is the case — 291 works where the run before
  // had 1906, every item unchanged, `success`. A run whose sweep was refused
  // is the same: the kind's rule was not applied to what it no longer admits,
  // and the collapse that refused it is what a person has to look at.
  if (progress.errors === 0) {
    return skipped.withdrawal === null && skipped.admissionSweep === null && !progress.unavailableModel ? 'success' : 'partial';
  }
  // A run that touched nothing at all failed; one that found everything already
  // current did not, even if a straggler errored.
  const seen = progress.created + progress.updated + progress.unchanged;
  return seen === 0 ? 'failed' : 'partial';
}

/**
 * Why each of the run's three guards did nothing, or null where it ran or never
 * got its turn: missing detection's coverage floor, the works floor that keeps
 * withdrawals back (ADR-0044), and the admission sweep's floor (ADR-0024).
 */
export interface GuardSkips {
  detection: string | null;
  withdrawal: string | null;
  admissionSweep: string | null;
}

/**
 * The counters and the guards' verdicts a log row is closed with, whichever
 * way the run ended. `fetched` is the caller's: what the source handed over on
 * a finished run, how many items the loop was given on a failed one.
 */
export function runCounters(
  progress: SyncProgress,
  fetched: number,
  skipped: GuardSkips,
): SyncLogStats {
  return {
    fetched,
    created: progress.created,
    updated: progress.updated,
    unchanged: progress.unchanged,
    missing: progress.missing,
    curatedConflicts: progress.curatedConflicts,
    held: progress.held,
    filtered: progress.filtered,
    errors: progress.errors,
    detectionSkippedReason: skipped.detection,
    withdrawalSkippedReason: skipped.withdrawal,
    admissionSweepSkippedReason: skipped.admissionSweep,
    liveRequests: progress.liveRequests,
    paidQuestions: progress.paidQuestions,
  };
}

/**
 * The line the admin panel shows over a finished run's bar.
 *
 * The withdrawal and sweep reasons ride the sentence too: on a run with no
 * errors they are the whole of why the verdict says partial, and the panel
 * shows this line before it shows the log row.
 */
export function completionMessage(
  progress: SyncProgress,
  finalStatus: 'success' | 'partial' | 'failed',
  guards: Pick<GuardSkips, 'withdrawal' | 'admissionSweep'>,
): string {
  const verdict = finalStatus === 'success' ? 'Complete' : `Complete (${finalStatus})`;
  const skipped = (guards.withdrawal === null ? '' : `; withdrew nothing — ${guards.withdrawal}`)
    + (guards.admissionSweep === null ? '' : `; delisted nothing — ${guards.admissionSweep}`);
  return `${verdict}: ${progress.created} created${createdPhrase(progress)}, ${progress.updated} updated, `
    + `${progress.unchanged} unchanged (${progress.held} held), ${progress.missing} missing, `
    + `${progress.errors} errors${skipped}${pinsSentence(progress.pins, progress.dryRun)}`
    + visitQuestionsSentence(progress.visitQuestions, progress.dryRun)
    + timeProposalsSentence(progress.timeProposals, progress.dryRun)
    + addressesSentence(progress.addresses)
    + lifeMarkersSentence(progress.lifeMarkers)
    + lifeHomesSentence(progress.lifeHomes)
    + partYearsSentence(progress.partYears)
    + articleYearsSentence(progress.articleYears)
    + lineChecksSentence(progress.lineChecks)
    + (progress.alone ? '; run alone, from the pass\'s whole gather: the pass\'s other kinds did not run' : '')
    + keptGatherSentence(progress.keptGather)
    + brokenOutlinesSentence(progress.brokenOutlines)
    + unavailableModelSentence(progress.unavailableModel)
    + liveRequestsSentence(progress.liveRequests);
}

/** Which places keep the outline read before, for the closing line: named at every run until the border is whole (#3876). */
export function brokenOutlinesSentence(places: readonly string[] | undefined): string {
  if (!places?.length) return '';
  return `. The outline read before is kept where the border is broken on OpenStreetMap now: ${places.join(', ')}`;
}

/** That the run left something unread because it had sent its share of requests (ADR-0303); nothing otherwise. */
function liveRequestsSentence(asked: SyncProgress['liveRequests']): string {
  if (!asked?.stopped) return '';
  return `. Wikipedia, Commons and Wikidata were asked ${asked.share} times, the most this run may, so some answers wait for the next run`;
}

/**
 * Which of the places the run created are casts of a work cast more than once,
 * each a place of its own (#2790), or parts of a serial site, one for each new
 * line of its list (#2652), and of how many works or sites: "8 created (casts
 * of 3 works)", "174 created (parts of 85 sites)", or "10 created (8 of them
 * casts of 3 works)" beside other places. Nothing where the run created
 * neither.
 */
function createdPhrase(progress: Pick<SyncProgress, 'created' | 'castsCreated' | 'partsCreated'>): string {
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const kinds: Array<{ places: number; what: string }> = [];
  const casts = progress.castsCreated;
  if (casts && casts.places > 0) {
    kinds.push({
      places: casts.places,
      what: `${plural(casts.places, 'a cast', 'casts')} of ${casts.works} ${plural(casts.works, 'work', 'works')}`,
    });
  }
  const parts = progress.partsCreated;
  if (parts && parts.places > 0) {
    kinds.push({
      places: parts.places,
      what: `${plural(parts.places, 'a part', 'parts')} of ${parts.sites} ${plural(parts.sites, 'site', 'sites')}`,
    });
  }
  if (kinds.length === 0) return '';
  if (kinds.length === 1 && kinds[0].places === progress.created) return ` (${kinds[0].what})`;
  const each = kinds.map(kind => `${kind.places} of them ${kind.what}`);
  return ` (${each.join(', ')})`;
}

/**
 * Which of the pass's shared steps a dry run read back rather than made
 * (#2424, ADR-0196): when each was kept, and the builds its key names.
 */
function keptGatherSentence(note: KeptGatherNote | undefined): string {
  if (!note || (!note.places && !note.pool)) return '';
  const steps = [
    note.places ? `the gather of places kept at ${note.places.toISOString()}` : null,
    note.pool ? `the surroundings pool kept at ${note.pool.toISOString()}` : null,
  ].filter((step): step is string => step !== null);
  return `; read ${steps.join(' and ')}, made by the same code over the same builds (${note.builds ?? 'unknown'}) and admitted rows`;
}

/**
 * What the run said of the curators' pins on admission (#1370), for its closing
 * line: nothing where the source has no pin the run read.
 */
export function pinsSentence(pins: PinTally | undefined, dryRun = false): string {
  if (!pins || pins.asked + pins.waiting + pins.agreed + pins.standing === 0) return '';
  const waiting = pins.waiting ? `, ${pins.waiting} still asked from an earlier run` : '';
  const standing = pins.standing ? `, ${pins.standing} left as the curator answered` : '';
  // A preview writes no question, so its history says what it would have asked.
  return `; pins: ${pins.asked} ${dryRun ? 'would be asked' : 'asked'} about again${waiting}, ${pins.agreed} agreed with${standing}`;
}

/**
 * A model its provider no longer serves (#3086), at the end of the closing
 * line, as sentences of their own: the step that asks it read nothing, and
 * the run says where the admin picks another rather than ending `success`
 * with nothing read.
 */
export function unavailableModelSentence(unavailable: SyncProgress['unavailableModel']): string {
  if (!unavailable) return '';
  const left = unavailable.unread === 1 ? 'place was' : 'places were';
  const another = unavailable.setting === null
    ? 'That model is named in the code, not in AI Settings, so a code change picks another.'
    : `Pick another model for "${unavailable.setting}" in AI Settings.`;
  return `. The provider no longer serves ${unavailable.model}, so ${unavailable.unread} ${left} left for the next run`
    + ` of ${unavailable.step}. ${another}`;
}

/**
 * What the check of the run's *Commemorates* lines against their articles came
 * to (#3365), for its closing line: nothing where it checked none.
 */
export function lineChecksSentence(tally: LineCheckTally | undefined): string {
  if (!tally || (tally.checked === 0 && tally.unread === 0)) return '';
  return `. Commemorates lines: ${tally.checked} checked against their articles, ${tally.dropped} had a name refused`
    + (tally.unread ? `, ${tally.unread} left as they were, as ${whyUnread(tally)}` : '');
}

/** Why a run left lines unchecked. */
function whyUnread({ limited, spent }: LineCheckTally): string {
  if (limited) return `${limited === 'day' ? 'today' : 'this month'}'s AI spending limit was reached`;
  return spent ? 'this run had asked the most questions one may, and the next asks about them' : 'Wikipedia or a model did not answer';
}

/**
 * What the run asked of its offered places (#1770), for its closing line:
 * nothing where it read none.
 */
export function visitQuestionsSentence(tally: VisitQuestionTally | undefined, dryRun = false): string {
  if (tally?.failed) return '; places with nothing to see: not asked, the step failed (see the backend log) — the next run asks';
  if (tally?.stopped && tally.read === 0) return '; places with nothing to see: stopped by Cancel before any was read';
  const limit = tally?.limited && `${tally.limited.period === 'day' ? 'today' : 'this month'}'s AI spending limit was reached`;
  if (!tally || (tally.read === 0 && !tally.unread && !tally.limited)) return '';
  return `; places with nothing to see: ${tally.asked} ${dryRun ? 'would be asked' : 'asked'} of a curator`
    + (tally.gone ? `, ${tally.gone} of them about when they went` : '')
    + `, of ${tally.short} that fewer than two witnesses vouch for among ${tally.read} read`
    + (tally.unread ? `, ${tally.unread} left for later runs as their map, photographs or article was not read` : '')
    + (tally.limited ? `, ${tally.limited.notRead} left for the next run as ${limit}` : '')
    + (tally.stopped ? ', stopped by Cancel' : '');
}

/**
 * What the run proposed of its offered places' closures and seasons (#2649),
 * for its closing line, which the run's row keeps: a curator's count of
 * proposals traces to the run that wrote them. Nothing where no object of the
 * layer carries opening hours for the places it offers.
 */
export function timeProposalsSentence(tally: TimeProposalTally | undefined, dryRun = false): string {
  if (tally?.failed) return '. Closures and seasons were not proposed, as the step failed. The next run proposes them';
  if (!tally) return '';
  return `. Closures and seasons: ${tally.proposed} ${dryRun ? 'read' : 'proposed to a curator'}, `
    + `${tally.withdrawn} taken back, from ${tally.objects} OpenStreetMap objects with opening hours`;
}

/** Why a run left inscriptions unread, as its closing line says it. */
const UNREAD_AS: Readonly<Record<NonNullable<LifeMarkersTally['why']>, string>> = {
  'not-configured': 'no JEV_API_KEY is set',
  'spending-limit': 'the AI spending limit was reached',
  'run-limit': 'this run spent all it may',
  failed: 'Jev did not answer',
};

const studiedSentence = (studied: number): string =>
  (studied === 0 ? '' : `. Places where the person only studied, left out: ${studied}`);

/**
 * What a run of Famous people's markers knows nothing of (ADR-0277), for its
 * closing line: the markers with no inscription, how many of them a photo speaks
 * for and of how many the photos were not read (ADR-0294), how many are out as
 * places of study, and, where Jev did not read an inscription, how many places
 * stand as they were and how many markers wait, and how often it did not read
 * what a person did at a marker it wrote.
 */
export function lifeMarkersSentence(tally: LifeMarkersTally | undefined): string {
  if (!tally) return '';
  const silent = `. Markers without an inscription on OpenStreetMap: ${tally.fromPhotos} told by a photo on Commons, ${tally.silent} by nothing`;
  const photos = tally.photosStanding + tally.photosWaiting === 0 ? ''
    : `, and ${tally.photosStanding + tally.photosWaiting} whose photos the copy of Commons was not looked through for: `
      + `${tally.photosStanding} on places left as they are, ${tally.photosWaiting} left out`;
  const studied = studiedSentence(tally.studied);
  const unread = tally.why === null ? '' : `. Inscriptions left unread, as ${UNREAD_AS[tally.why]}: `
    + `${tally.standing} on places left as they are, ${tally.waiting} on new markers the next run reads`;
  const acts = tally.actsWhy === null ? '' : `. What the people did at the markers left unread, as ${UNREAD_AS[tally.actsWhy]}: `
    + `${tally.actsUnread}, which the next run reads`;
  return `${silent}${photos}${studied}${unread}${acts}${placePhotosSentence(tally.photos)}`;
}

/** How many places a photo of Commons shows, and how many the kept copy was not looked through for. */
function placePhotosSentence({ given, unread }: PlacePhotosTally): string {
  const shown = `. Places shown by a photo of Commons, as their source names no picture: ${given}`;
  return unread === 0 ? shown : `${shown}. Places without a picture that copy was not looked through for: ${unread}, which the next build of it does`;
}

const costOf = (usd: number): string => (usd > 0 && usd < 0.01 ? 'less than $0.01' : `$${usd.toFixed(2)}`);

/** What the run asked Jev and paid, said where it asked nothing too: "Jev was asked 5300 times for $0.22, of the $0.50 a run may spend". */
function jevCostSentence({ calls, usd, limitUsd }: Pick<LifeHomesTally, 'calls' | 'usd' | 'limitUsd'>): string {
  if (calls === 0) return '. Jev was asked nothing';
  return `. Jev was asked ${calls} ${calls === 1 ? 'time' : 'times'} for ${costOf(usd)}, of the $${limitUsd.toFixed(2)} a run may spend`;
}

/** What a run changes of the addresses one source gives, for its closing line; nothing where that is nothing. */
function addressSentence(from: string, { gained, changed, lost }: AddressTally): string {
  return gained + changed + lost === 0 ? '' : `. Addresses from ${from}: ${gained} new, ${changed} changed, ${lost} removed`;
}

const addressesSentence = (tally: SyncProgress['addresses']): string =>
  (tally ? addressSentence('Wikidata', tally.wikidata) + addressSentence('the map', tally.osm) : '');

/** What the run read in people's biographies, and what is left of them for the next: "Places the biographies of famous people name: 2600, 390 of them part of the life, for $0.26". */
function biographiesSentence(tally: LifeHomesTally['biographies'], why: string): string {
  if (tally === null) return '. The biographies of famous people were not read, as their copy is not built under Public Dumps';
  const { pairs, taken, unread, usd } = tally;
  const paid = usd === 0 ? '' : `, for ${costOf(usd)}`;
  const left = unread === 0 ? '' : `. Of them ${unread} left for the next run${why}`;
  return `. Places the biographies of famous people name: ${pairs}, ${taken} of them part of the life${paid}${left}`;
}

/**
 * What Famous people's houses read of the articles, for the run's closing line,
 * what is left for the next run where anything could not be read (ADR-0293), and
 * what the reading cost.
 */
export function lifeHomesSentence(tally: LifeHomesTally | undefined): string {
  if (!tally) return '';
  const read = `. Articles read of places that may be a home: ${tally.articles}`;
  const standing = tally.standing === 0 ? '' : `. Houses left as they are, as this run could not tell whose they were: ${tally.standing}`;
  const why = tally.why === null ? '' : `, as ${UNREAD_AS[tally.why]}`;
  // The reason stands with what it left for the next run, and by itself where that is nothing.
  const alone = why === '' || tally.waiting + tally.actsUnread + (tally.biographies?.unread ?? 0) > 0 ? '' : `. Articles left unread${why}`;
  const waiting = tally.waiting === 0 ? '' : `. New places left unread${why}: ${tally.waiting}, which the next run reads`;
  const noArticle = tally.noArticle === 0 ? '' : `. New places whose article the copy does not hold: ${tally.noArticle}. `
    + 'They wait for a newer copy';
  const acts = tally.actsUnread === 0 ? '' : `. What the people did at the houses left unread${why}: ${tally.actsUnread}, which the next run reads`;
  const namesakes = tally.namesakes === 0 ? '' : `. Times an article meant somebody else of a person's name: ${tally.namesakes}`;
  const posts = tally.posts === 0 ? '' : `. Times somebody on no list was left out, as there for a post alone: ${tally.posts}`;
  const undrawn = tally.undrawn === 0 ? '' : `. Houses left out, as nobody there is on a list or draws a traveller by what they did: ${tally.undrawn}`;
  const unknown = tally.unknown === 0 ? '' : `. Linked articles not asked about, as the Wikidata copy does not hold them: ${tally.unknown}`;
  const addresses = addressesSentence(tally.addresses);
  return `${read}${biographiesSentence(tally.biographies, why)}${unknown}${namesakes}${posts}${undrawn}${studiedSentence(tally.studied)}${standing}${alone}${waiting}${noArticle}${acts}${addresses}${jevCostSentence(tally)}${placePhotosSentence(tally.photos)}`;
}

/** Why some articles a run reads were left unread, those on extended sites or on when a place was finished. */
const ARTICLES_UNREAD_AS: Readonly<Record<NonNullable<PartYearsTally['why']>, string>> = {
  ...UNREAD_AS,
  articles: 'Wikipedia did not give their articles',
  requests: 'this run asked Wikipedia as often as it may',
  cancelled: 'Cancel stopped the reading',
  step: 'the reading failed, which the backend log explains',
};

/**
 * What the World Heritage run knows of when each part of an extended site
 * joined the List (ADR-0322), for its closing line, and what it left for the
 * next run where it could not read of some or write what it read.
 */
export function partYearsSentence(tally: PartYearsTally | undefined): string {
  if (tally?.failed) return '. Parts of extended sites: the years they joined the List were not worked out. The step failed, which the backend log explains, and the next run does it';
  if (!tally) return '';
  if (tally.parts === 0) return '. Parts of extended sites: none, by the list this run read and the parts the catalogue holds';
  const unwritten = tally.unwritten === 0 ? ''
    : `. Years worked out and not written: ${tally.unwritten}. The backend log says why, and the next run writes them`;
  const unknown = tally.parts - tally.known;
  const known = `. Parts of extended sites: ${tally.known} of ${tally.parts} with the year they joined the List`;
  if (unknown === 0) return known + unwritten;
  const left = tally.unread > 0 && tally.why ? `. Left for the next run, as ${ARTICLES_UNREAD_AS[tally.why]}: ${tally.unread}` : '';
  return `${known}, ${unknown} not known${left}${unwritten}`;
}

/**
 * The places whose Wikipedia article a run could not read for the year they
 * were finished (ADR-0362), for its closing line; nothing where it read them all.
 */
export function articleYearsSentence(tally: ArticleYearsTally | undefined): string {
  if (!tally?.why || tally.unread === 0) return '';
  return `. Places whose Wikipedia article was not read for the year they were finished, as ${ARTICLES_UNREAD_AS[tally.why]}: `
    + `${tally.unread} of ${tally.places}. They keep their dates, and the next run reads the articles`;
}

export async function recordSyncFailure(
  config: Pick<SyncServiceConfig<unknown>, 'sourceId' | 'logPrefix'>,
  progress: SyncProgress,
  err: unknown,
  errorDetails: ErrorDetail[],
  changes: ChangeRecord[],
  alreadyRecorded: boolean,
  // Decided by the caller, before this is called: everything below awaits, and
  // the database outage that lands a run here would reject `updateSyncLog`, so
  // a verdict produced in here could never be relied on to come back.
  verdict: Exclude<RunVerdict, 'complete'>,
  // The guards' verdicts, kept on the row a failed run leaves too: a run that
  // skipped detection, withdrawal or the sweep and then died is both, and a
  // card reading only `failed` over a NULL would not say why nothing was
  // delisted, withdrawn or swept before the failure. Null where the step that
  // produces each never ran.
  skipped: GuardSkips,
): Promise<void> {
  const errorMsg = err instanceof Error ? err.message : String(err);
  // Logged first: every write below awaits, and the outage that brought the
  // run here can reject them before a later line runs.
  if (verdict === 'cancelled') {
    // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- logPrefix is a module constant supplied by the sync services
    console.log(`${config.logPrefix} Cancelled:`, errorMsg);
  } else {
    // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- logPrefix is a module constant supplied by the sync services
    console.error(`${config.logPrefix} Failed:`, errorMsg);
  }

  // The card polls this, so it carries a sentence; the error's own text goes
  // to the server log above and to the run's log row, which the sync history
  // shows (#1021). The card puts "The sync failed: " before it. It points at
  // the history only once the row holding the cause has been written: a run
  // whose row was never created, or whose update the outage rejects, has no
  // entry there that says why.
  const failed = verdict !== 'cancelled';
  progress.statusMessage = failed ? sentenceFor(err, 'the server log has the cause.') : 'Sync cancelled.';

  if (progress.logId) {
    errorDetails.push({ externalId: 'system', error: errorMsg });
    try {
      if (!alreadyRecorded) await recordSyncChanges(changes);
    } catch (recordErr) {
      // Same marker the success path leaves: the run card reads it to tell a
      // lost record apart from a run that predates the changeset entirely.
      const msg = recordErr instanceof Error ? recordErr.message : String(recordErr);
      errorDetails.push({ ...CHANGESET_LOST_MARKER, error: `Failed to record changeset: ${msg}` });
      console.error('%s Failed to record changeset:', config.logPrefix, msg);
    }
    await updateSyncLog(progress.logId, verdict, runCounters(
      progress, progress.total, skipped,
    ), errorDetails);
    if (failed) progress.statusMessage = sentenceFor(err, 'its entry in the sync history has the cause.');
  }
}
