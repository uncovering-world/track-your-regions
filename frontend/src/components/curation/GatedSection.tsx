/**
 * One kind's question about a place a gated source is holding, and its answers.
 *
 * `WaitingToPublish.tsx` says what the three gated questions are and why they
 * share a card; this file is the body of that card for one membership. A place
 * in one kind has one section, drawn exactly as the card always was; a place in
 * two kinds that both ask (#1264) has a section per kind under one header,
 * because every answer here is written under that kind's membership and no
 * other's.
 */

import { admissionLine } from './admissionWords';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { HELD_CREDIT_FIELD } from '@tyr/shared/pictures';
import {
  Box, Typography, Stack, Divider, Link, Collapse,
} from '@mui/material';
import {
  declineHeld,
  publishExperience,
  refuseArrival,
  refuseContents,
  type HeldSelectionPart,
  type PublishRequest,
  type RefuseContentsBody,
} from '../../api/curation';
import { namedMembership } from '../../utils/namedMembership';
import type { HeldPart, ProposedField, ReviewQueueItem } from '../../api/reviewQueue';
import { plural } from '../../utils/plural';
import { worldViewList } from '../../utils/worldViewList';
import { CHANGE_ANSWERS, CHANGE_COLUMNS, SAID } from './selection/answerWords';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { GatedRow } from './queueCard';
import { FactTable, ProposalSummary } from './FactTable';
import { askedSince } from './askedSince';
import { partGroups, ROWLESS_PROPOSAL, rowsFor, type FactRow } from './factRows';
import { HeldAnswer, wholeHeldSelection, type HeldSelection } from './HeldAnswer';
import { LeftWorkRows } from './LeftWorkRows';
import { LINK_PERIODS_FIELD } from '@tyr/shared/lifetime';
import { FieldRows } from './FieldRows';
import { footLine, proposedOf, rowsByField } from './fieldRowWords';
import { heldRefusalOutcomeFor, mergedPublishResult, publishOutcomeFor } from './publishOutcome';
import { PartPreviewDialog } from './PartPreviewDialog';
import { ArrivedTable, RowAnswer } from './ArrivedTable';
import {
  HERITAGE_KEEP_OUT_REASONS, HERITAGE_KEEP_OUT_WORDS, HeritageArrivalTable, heritageArrivalQuestion, heritagePublishLabel,
} from './HeritageArrival';
import { movedPointGroups } from './movedPointGroups';
import { sectionKind, sharedKinds, type GatedGroup } from './gatedGroup';
import { VisitReadingLine } from './VisitReadingLine';
import { KindReadingLine, suggestedKindOf, useKindReading } from './KindReadingLine';
import { ArrivalKindChoice } from './ArrivalKindChoice';
import { ArrivalFacts, arrivalFoot } from './ArrivalFacts';
import { AdmissionFiguresFold, FiguresUnread, admissionClaim, useAdmissionFigures } from './AdmissionFiguresFold';
import { notOfKind } from '../../utils/experienceTypes';
import { CrowdingWayIn } from './crowding/CrowdingWayIn';
import { ReasonedButton } from '../shared/ReasonPick';
import { REFUSAL_REASON_CODES } from '@tyr/shared/curationLog';

type TurnAwayReason = (typeof REFUSAL_REASON_CODES)[number];

/**
 * The counts, as numbers and as a floor under the query that casts them.
 *
 * `COUNT(...)` is `bigint` and `pg` returns those as strings, so the queue casts
 * both counts to `int` — measured, not assumed: before the cast this arrived as
 * `"1"`. Coercion here costs one call and covers the plural rule below, which is
 * the part arithmetic coercion would not: it compares against 1, and `'1' === 1`
 * is false, so a raw bigint would have a curator reading "1 points".
 */
function count(value: number | undefined): number {
  return Number(value ?? 0);
}

/**
 * One kind's question about a place: what is open about it, and the buttons
 * that answer it. A place in two kinds can be asked by both (#1264), and each
 * answer is that kind's membership's alone, so each kind gets its own section.
 *
 * Its answers go through `useReviewAnswer` (#2718): an answer that settles the
 * card steps it aside at the press, and a refusal brings it back unchanged with
 * the reason on it, re-reading nothing, since the server wrote nothing. The one
 * refusal after which the server did write something is a narrowed section's
 * second request (`publish` in `useSectionAnswers`), which re-reads the place.
 */
export function GatedSection({ group, heading, onDone }: {
  group: GatedGroup;
  /** "<Kind> asks", on a card with more than one section; none on a card with one. */
  heading?: string;
  onDone: (message?: string) => void;
}) {
  const { arrival, held, contents } = group;
  const item = arrival ?? held ?? contents!;
  // Each kind's question, its code in words (#2650): why a door alone let it in.
  // A kind's run asks it of its own membership, so the place's section, which
  // speaks for several kinds, does not repeat it (#1599).
  const askedNote = group.sharedBy || !item.admission_whys?.length
    ? undefined
    : item.admission_whys.map(({ why }) => admissionLine(why, { name: item.name }).text).join(' ');
  // Which part is open. Nothing a curator opened here outlives the section:
  // `GatedCard` keys each section on its place and membership, so moving to
  // the next waiting row remounts it, and a part of one object is never
  // corrected under the next object's name or id.
  const [openPart, setOpenPart] = useState<HeldPart | null>(null);
  // Whether the arrival's "Another kind ▾" is open, and the kind it
  // opened with: the live kind Jev's reading names (#2342), where it named one
  // the form can offer.
  const [kindChoice, setKindChoice] = useState<{ kindId?: number } | null>(null);
  const kindReading = useKindReading(group.id, item.name, Boolean(arrival));

  const proposed = held?.proposed ?? [];
  // The credit beside the danger fields: whose photograph readers see today, for a
  // picture row on a card that proposes a picture and no credit beside it.
  const context = {
    proposed, inDanger: item.in_danger, dangerSince: item.danger_since, imageCredit: item.image_credit ?? null,
    experienceId: item.id, place: { name: item.name, externalId: item.external_id },
  };
  const rows = rowsFor(proposed, context);
  // The held fields of the object's parts, one group per part under the object's
  // own (ADR-0037): a change inside a part is a change on the object's card, not
  // a separate queue. The summary counts every row, since a curator deciding
  // whether to publish is deciding about all of it.
  // A work's time at the museum is asked as a row of its own (mock C2), the rest of its fields in the parts' table.
  const { leftWorks, otherParts } = splitLeftWorks(held?.proposed_parts ?? []);
  const parts = partGroups(otherParts, context, { offeredLocations: item.offered_locations }, setOpenPart);
  // A point the source moved is a change to what readers see, asked beside the
  // parts' held fields; the point that is the object's own coordinate moving is
  // the coordinates row itself and gets no group (`movedPointGroups.ts`).
  const moved = movedPointGroups(contents, item.name);
  const partRows = [...parts, ...moved].flatMap(group => group.rows);
  // Every field the card holds, the parts' included: what publishing writes, and what the
  // note over an empty table names when none of them makes a row.
  const heldFields = [...proposed, ...(held?.proposed_parts ?? []).flatMap(part => part.fields)];
  const works = count(contents?.pending_treasures);
  const points = count(contents?.pending_locations) - count(contents?.pending_moved_locations);
  const [showHow, setShowHow] = useState(false);

  const { answer, publish, refuse, keepOut, turnDown } = useSectionAnswers(group, item, heading, onDone);
  const answering = answer.busy;
  // A World Heritage arrival asks its own question, in its own words (#2648).
  const heritage = arrival?.heritage ?? null;
  const heritageAsks = heritage && arrival ? heritageArrivalQuestion(item.name, heritage, seenIn(arrival)) : null;
  // An arrival in a kind asks its question first, the claim above it and its answers right under it,
  // and folds what the rule read below them (the maintainer, 2026-11-30); a World Heritage arrival
  // and a held or unread section keep their tables first, each row its own answer.
  const asksKind = Boolean(arrival && !heritage);
  const figuresRead = useAdmissionFigures(asksKind ? arrival?.membership_id : null);
  const figures = figuresRead.data;
  const { claimed, byAMark } = arrivalDoor(group, item);

  const partFields = (held?.proposed_parts ?? []).flatMap(part => part.fields).length;
  const { heldOnly, rowsAnswerAll } = wholeAnswers({
    others: { arrival, heading, points, works, moved: moved.length },
    proposed, rows, partRows, partFields,
  });
  // A field row's answer settles the card where it is the last thing the card asks.
  const lastField = (field: string, said: string) => (
    heldOnly && partFields === 0 && proposed.every(f => f.field === HELD_CREDIT_FIELD || f.field === field) ? said : undefined
  );
  const wholeSaid = wholeAnswerSaid(Boolean(arrival), heldOnly && points === 0 && works === 0);

  // The card's answers, one record each, after the tables. Current first, as on every
  // change card (#2650), and none coloured: an arrival nobody let in is kept out now.
  const answers = (
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      {/* The arrival's no (#852): kept out, the way a rule's refusal is, with its reason
          picked from the list (#863), "Not a <kind>" first. Everything else on a card is
          answered on its own row, so a card-level no would only say one of those twice. */}
      {arrival && (
        <ReasonedButton
          label={heritage ? 'Keep out' : 'Keep it out'}
          reasons={heritage ? HERITAGE_KEEP_OUT_REASONS : REFUSAL_REASON_CODES}
          words={heritage ? HERITAGE_KEEP_OUT_WORDS : { 'not-this-kind': notOfKind(arrival.kind_id, arrival.kind_name) }}
          heading="Why keep it out?"
          busy={answering}
          onRecord={(reasonCode, note) => keepOut({ reasonCode, note })}
        />
      )}
      {heldOnly && (
        <AnswerButton
          variant="outlined"
          color="inherit"
          busy={answering}
          onClick={() => refuse(wholeHeldSelection(proposed, held?.proposed_parts ?? []), SAID.keptCurrent)}
        >
          {CHANGE_ANSWERS.keepAll}
        </AnswerButton>
      )}
      {/* Neither of a change's answers is coloured, as on the conflict card:
          the screen must not recommend one. */}
      <AnswerButton
        variant="outlined"
        color="inherit"
        busy={answering}
        onClick={() => publish(undefined, wholeSaid)}
      >
        {heritage ? heritagePublishLabel(heritage) : publishLabel(group, heading !== undefined, points === 0 && works === 0)}
      </AnswerButton>
      {/* The arrival's third answer (#2213): the kind it belongs in instead. */}
      {arrival && !heritage && (
        <ArrivalKindChoice
          experienceId={group.id}
          name={item.name}
          membershipId={arrival.membership_id}
          arrivingKind={arrival.kind_name}
          initialKindId={kindChoice?.kindId}
          open={kindChoice !== null}
          onOpen={() => setKindChoice({ kindId: suggestedKindOf(kindReading, arrival.kind_id) })}
          onClose={() => setKindChoice(null)}
          answer={answer}
        />
      )}
    </Stack>
  );

  return (
    <Box sx={heading ? { border: 1, borderColor: 'divider', borderRadius: 1, p: 2 } : undefined}>
      {heading && (
        <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mb: 1 }}>{heading}</Typography>
      )}
      {/* An arrival in a kind is a table of what it was read as (#2703): its kind and type,
          why the rule let it in and where it stands, each with where it was read; what the
          rule read of it folds under the table. */}
      {asksKind && arrival && (
        <Box sx={{ mb: 2 }}>
          <ArrivalFacts item={arrival} claimed={admissionClaim(claimed, figures)} />
          {figures && <AdmissionFiguresFold figures={figures} name={item.name} median marks={byAMark} />}
          {figuresRead.isError && <FiguresUnread onRetry={figuresRead.refetch} />}
        </Box>
      )}
      {heritageAsks && (
        <>
          <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600 }}>{heritageAsks.question}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{heritageAsks.line}</Typography>
        </>
      )}

      <Stack divider={<Divider flexItem />} spacing={1.5} sx={{ mb: 2 }}>
        {arrival && heritage && <HeritageArrivalTable item={arrival} heritage={heritage} />}

        {/* A card whose held fields, its parts' included, make no row — a fact with no value on
            either side (#1774) — would otherwise read "proposes nothing" over an empty table while its
            button wrote them. Where a part asks something, or unread works or points
            arrived beside the held half, or a work left, the tables below say what the card asks, and
            "asks nothing of you" would contradict them. */}
        {heldFields.length > 0 && rows.length === 0 && partRows.length === 0 && leftWorks.length === 0 && works === 0 && points === 0 && (
          <GatedRow label="fields">
            <Typography variant="body2">
              The source proposed{' '}
              {ROWLESS_PROPOSAL}, which nothing readers see. Publishing writes them
              and asks nothing of you.
            </Typography>
          </GatedRow>
        )}

        {/* The place's own fields as rows of data (#2700): the field, what readers see
            now, what is proposed, where it was read and the two answers, one row each.
            One answer settles a fact every kind proposes alike (#1599), so the rows
            name no run and no kind. */}
        {rows.length > 0 && (
          <FieldRows
            fields={rowsByField(rows).map(([field, fieldRows]) => ({ field: proposedOf(proposed, field), rows: fieldRows }))}
            place={{ wikidataItem: item.external_id, wikipediaUrl: item.wikipedia_url ?? null }}
            placeId={group.id}
            busy={answering}
            onKeep={field => refuse({ fields: [field] }, lastField(field, SAID.keptCurrent))}
            onTake={field => publish({ heldFields: [field], expectedSyncLogId: held?.sync_log_id ?? 0 }, lastField(field, SAID.usedProposed))}
          />
        )}

        {/* A work that left (#2622): when it was here, asked in the place's own field rows. */}
        {leftWorks.length > 0 && (
          <LeftWorkRows
            parts={leftWorks}
            field={LINK_PERIODS_FIELD}
            busy={answering}
            onKeep={part => refuse({ parts: [periodsOf(part)] })}
            onTake={part => publish({ heldParts: [periodsOf(part)], expectedSyncLogId: held?.sync_log_id ?? 0 })}
          />
        )}

        {partRows.length > 0 && (
          <GatedRow label="changes">
            {/* What the run proposes of the parts, counted by kind, before a single
                row: whether a value readers see is being replaced or a fact is
                appearing where there was none (#570). */}
            <ProposalSummary
              lead={summaryLead(held, group.sharedBy)}
              rows={partRows}
              trailing={held ? askedSince(held) : null}
            />
            {/* The parts' fields in the table the conflict card drew before (#2222):
                a part's group is headed by the part's name and a way to open it. */}
            <FactTable
              groups={[...parts, ...moved]}
              labels={CHANGE_COLUMNS}
              // One fact at a time (#722), because a run improves and damages in
              // the same breath: run 68 wants to drop "(Phase II)" from Getbol's
              // name and to rewrite its description for the 2026 extension, and
              // until now those were one button. The subject comes with the field
              // because a field name is not an identity across groups — two works
              // in one museum both have an attribution row.
              answer={(field, _fieldRows, subject) => (subject.movedPointId !== undefined ? (
                // A moved point is answered by its id: published, it replaces the
                // pin readers see; turned down, it stays hidden and readers keep
                // the pin it would have replaced (ADR-0083).
                <RowAnswer
                  asChange
                  busy={answering}
                  onPublish={() => publish({ locationIds: [subject.movedPointId!] })}
                  onRefuse={() => turnDown({ locationIds: [subject.movedPointId!] })}
                />
              ) : (
                <HeldAnswer
                  subject={subject}
                  field={field}
                  busy={answering}
                  onPublish={selection => publish({
                    heldFields: selection.fields,
                    heldParts: selection.parts,
                    expectedSyncLogId: held?.sync_log_id ?? 0,
                  })}
                  onRefuse={selection => refuse(selection)}
                />
              ))}
            />
            {/* What a part's two answers differ in, and the difference is not
                symmetric. Folded: it is read once, and five lines under every
                table were most of what a curator scrolled past. A place's own
                field row says it on its Keep button (`KEEP_SETTLES`). */}
            <Link component="button" type="button" variant="caption" underline="hover"
              onClick={() => setShowHow(v => !v)} aria-expanded={showHow}>
              How answers work
            </Link>
            <Collapse in={showHow}>
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5, maxWidth: '80ch' }}>
                Using one proposed value leaves the rest waiting. A picture is answered with its credit,
                shown under it on each side. “Keep current” settles the question and changes nothing readers see.
              </Typography>
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5, maxWidth: '80ch' }}>
                The run asks again only when it proposes something different. A moved point kept leaves its
                pin where it was. A field you have edited yourself keeps your wording either way.
              </Typography>
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5, maxWidth: '80ch' }}>
                On a card from before facts were asked one at a time, keeping the current source data, then
                using a new picture, publishes it uncredited. The refused credit may not be written, and the
                stored one names a different photograph.
              </Typography>
            </Collapse>
          </GatedRow>
        )}
        {(points > 0 || works > 0) && (
          <GatedRow label="arrived">
            <ArrivedTable
              group={group}
              item={item}
              contents={contents}
              works={works}
              points={points}
              busy={answering}
              onPublish={body => publish(body)}
              onRefuse={body => turnDown(body)}
              onDone={onDone}
            />
          </GatedRow>
        )}
      </Stack>

      <AnswerRefusal reason={answer.refusal} />
      {!rowsAnswerAll && answers}

      {!heritage && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5, fontSize: 13 }}>
          {footNote(group, heldFields)}
        </Typography>
      )}

      {/* The run's own question, beside the sentence saying what is being held.
          A rule that cannot settle a row writes down what it saw and holds it
          (ADR-0058), and the batch answer of #852 can dispose of the row
          without the object ever being opened: a question kept behind a toggle
          is one a curator can answer without having been shown it. */}
      {askedNote && !asksKind && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
          <Box component="span" sx={{ fontWeight: 600 }}>The run asks:</Box> {askedNote}
        </Typography>
      )}

      {/* Jev's reading of what a visitor finds there (#1768): beside the run's
          question, because it answers what the run's witnesses cannot — a part
          of a larger place, an object, a culture. Never chosen for the curator. */}
      {arrival && <VisitReadingLine experienceId={group.id} name={item.name} />}

      {/* Jev's reading of which kind it belongs to (#2342): a live kind is the
          one the third answer above opens with; a planned kind asks whether
          the place belongs there, for when the kind is built. */}
      {arrival && <KindReadingLine experienceId={group.id} name={item.name} arrivingKindId={arrival.kind_id} />}

      {/* The place among its neighbours of its type (#2282), where its kind shows a crowded city;
          an arrival's table says it in its own row. */}
      {!asksKind && <CrowdingWayIn item={item} />}

      <PartPreviewDialog
        part={openPart}
        onClose={() => setOpenPart(null)}
        object={{ id: group.id, name: item.name }}
        onDone={onDone}
      />
    </Box>
  );
}

/** The section's answers: one hook for all of them, whichever call each makes (#2718). */
function useSectionAnswers(group: GatedGroup, item: ReviewQueueItem, heading: string | undefined, onDone: (message?: string) => void) {
  const { arrival, held, contents } = group;
  // One answer for the section, whichever call it makes (#2718). Every one re-reads the
  // object's own caches, not only this queue: a publication changes the fields, the points,
  // the works and the counts every other surface reads, and the object's own read
  // (`experience.one`) shares its cache key with Discover and `CurationDialog`.
  //
  // Either answer in flight disables *every* button on the card, the object-level ones
  // included. Both endpoints take OBJECT_LOCK, and an object publish with no selection writes
  // every row still open: start refusing one field, click "Publish everything on this card"
  // before it lands, and if the publish wins the lock it writes the value being refused and
  // clears the pointer — the refusal then finds no proposal, answers 409, and the value is on
  // the site with no card left to answer. Guarding only the per-row buttons would leave the
  // two that publish the most as the way to lose the answer being given.
  const answer = useReviewAnswer({ placeId: group.id, onDone, scope: heading === undefined ? 'card' : `section:${group.membershipId ?? group.id}` });
  const queryClient = useQueryClient();
  // Only a card's one section steps the card aside: on a card two kinds ask on, the other's
  // question stays.
  const alone = heading === undefined;

  const publish = (body: PublishRequest | undefined, said?: string) => answer.press({
    // The membership the section is about (#1264): a held field's answer is
    // the held proposal's, anything else the arrival's where there is one, and
    // unread contents the membership whose run placed them (#1290).
    send: async () => {
      // A narrowed kind section names its rows (#1599), and a selection cannot
      // release contents in the same request, so its unread points and works
      // follow in a second one: the button still takes everything it shows.
      if (body === undefined && group.narrowed && contents) {
        const heldHalf = await publishExperience(group.id, { ...publishBodyFor(group), ...namedMembership(held?.membership_id) });
        try {
          const contentsHalf = await publishExperience(group.id, { contentsOnly: true, ...namedMembership(contents.membership_id) });
          return mergedPublishResult(heldHalf, contentsHalf);
        } catch (failure) {
          // What landed is said in the notice line, and why the rest did not on the card. The
          // held half is written, so the card comes back read again rather than offering it.
          onDone(publishOutcomeFor(item, heldHalf));
          invalidateExperiences(queryClient, { experienceId: group.id });
          throw failure;
        }
      }
      return publishExperience(group.id, {
        ...(body ?? publishBodyFor(group)),
        ...namedMembership(body?.heldFields !== undefined || body?.heldParts !== undefined
          ? held?.membership_id
          : (arrival ?? held ?? contents)?.membership_id),
      });
    },
    said: alone ? said : undefined,
    // Say what landed. The card steps aside, so this is the only place a released
    // withdrawal or a failed re-placement can be reported — and a publication whose
    // regions went stale must not read as an unqualified success.
    outcome: data => publishOutcomeFor(item, data),
  });

  // The other answer to one row (#722), its own call because it is its own act: publishing
  // writes columns, releases contents and can re-place the object, while refusing writes
  // nothing to the row at all and closes the question for that value alone. Refusing writes
  // nothing, so the object's caches need no re-read, but the queue's counts do, and they ride
  // on the same re-read the publish path uses rather than a second, narrower one.
  const refuse = (selection: HeldSelection, said?: string) => answer.press({
    send: () => declineHeld(group.id, { ...selection, ...namedMembership(held?.membership_id) }, held?.sync_log_id ?? 0),
    said: alone ? said : undefined,
    outcome: data => heldRefusalOutcomeFor(item, data),
  });
  // An arrival kept out (#852, ADR-0053) — written the way a rule's refusal
  // is, so the kept-out list is where it comes back from. Its own call for
  // the reason the held refusal is: it writes the membership and nothing else.
  const keepOut = ({ reasonCode, note }: { reasonCode: TurnAwayReason; note?: string }) => answer.press({
    send: () => refuseArrival(group.id, { ...namedMembership(arrival?.membership_id), reasonCode, note }),
    said: alone ? SAID.keptOut : undefined,
    outcome: () => keptOutOutcomeFor(item, true, {}),
  });
  // A no to unread rows — one work, one point, or the arrived section's all —
  // which stay hidden and stop being asked about. Refusing a point re-places
  // the object, since the point counts toward no region now; a moved point's
  // pin stays where readers see it (ADR-0083). Through the section's membership
  // (#1290): the no reaches the rows this kind placed and no other section's.
  // A part's no leaves the card asking about the rest, so it never steps the card aside.
  const turnDown = (body: RefuseContentsBody) => answer.press({
    send: () => refuseContents(group.id, { ...body, ...namedMembership(contents?.membership_id) }),
    outcome: data => keptOutOutcomeFor(item, false, data),
  });
  return { answer, publish, refuse, keepOut, turnDown };
}

/** The quiet line for a section's whole publish: an arrival let in, a change used, or a card published. */
function wholeAnswerSaid(arrival: boolean, changesOnly: boolean): string {
  if (arrival) return SAID.letIn;
  return changesOnly ? SAID.usedProposed : SAID.published;
}

/**
 * Who the changes table's rows come from: a run's held proposal, the runs of
 * every kind that proposes the place's facts alike (#1599), or the source's
 * moves alone.
 */
function summaryLead(held: ReviewQueueItem | undefined, sharedBy?: GatedGroup['sharedBy']): string {
  if (!held) return 'The source moved';
  if (sharedBy) {
    const { all, some } = sharedRuns(sharedBy);
    const lead = `${all.words} ${all.many ? 'propose' : 'proposes'}`;
    return some ? `${lead}, and ${some} some of them` : lead;
  }
  return 'The source proposes';
}

/** The kinds' runs that propose every fact of a lifted section, and those that propose some. */
function sharedRuns(sharedBy: NonNullable<GatedGroup['sharedBy']>): { all: { words: string; many: boolean }; some: string | null } {
  const named = (runs: NonNullable<GatedGroup['sharedBy']>) => listed(runs.map(run => run.kindName));
  const all = sharedBy.filter(run => run.proposesAll);
  const some = sharedBy.filter(run => !run.proposesAll);
  return { all: { words: named(all), many: all.length !== 1 }, some: some.length > 0 ? named(some) : null };
}

/**
 * Which of a card's whole answers stand. A card of held values alone answers
 * each value on its own row, so it carries no whole answer where every field it
 * holds makes a row (#2700): "Keep all current" and "Use all proposed" said its
 * rows' answers twice. A field that makes no row keeps them, since nothing else
 * would write or refuse it. A card with an arrival, a section's heading, arrived
 * points and works or a moved point keeps its publish: a moved point is a pin
 * turned down, not a field refused. A picture and its credit are one row.
 */
function wholeAnswers({ others, proposed, rows, partRows, partFields }: {
  /** What else the card holds: an arrival, a section's heading, arrived points and works, moved points. */
  others: { arrival: unknown; heading: string | undefined; points: number; works: number; moved: number };
  proposed: readonly { field: string }[];
  rows: readonly FactRow[];
  partRows: readonly FactRow[];
  partFields: number;
}): { heldOnly: boolean; rowsAnswerAll: boolean } {
  const plain = !others.arrival && others.heading === undefined && others.points + others.works + others.moved === 0;
  const heldOnly = plain && proposed.length + partFields > 0;
  const everyFieldAsked = proposed.every(f => f.field === HELD_CREDIT_FIELD || rows.some(row => row.field === f.field))
    && partFields === partRows.length;
  return { heldOnly, rowsAnswerAll: heldOnly && everyFieldAsked };
}

/**
 * The body `POST /:id/publish` gets for this group — one shape per case a
 * card can be in.
 *
 * A held proposal has a pointer to be stale against, so it names the run —
 * the only case that does — and its object publish also releases any
 * contents alongside it. A card with no held half but with contents open
 * sends `contentsOnly: true`: naming nothing at all would be an object
 * publish, which sets `curation_state = 'verified'` — a false claim that a
 * person read the museum when only its unread points and works were ever
 * looked at (ADR-0025 § 4.4), and a 409 waiting to happen the moment the row
 * also carries a claim's own pointer, since the endpoint then expects
 * `expectedSyncLogId`. An arrival has neither a held half nor a published
 * object underneath it, so `{}` — the object publish — is the one case it is
 * right for: there is no earlier verified state to misreport.
 */
function publishBodyFor({ held, contents, sharedBy, narrowed }: GatedGroup): PublishRequest {
  // The place's own facts are a selection out of one kind's proposal, and
  // a kind's section is what is left of its proposal once they are lifted
  // (#1599): naming no rows would publish, under either, rows the other shows.
  if (held && (sharedBy || narrowed)) {
    return {
      heldFields: nonEmpty((held.proposed ?? []).map(field => field.field)),
      heldParts: nonEmpty((held.proposed_parts ?? []).map(part => ({
        kind: part.kind, ref: part.item.ref, name: part.item.name, fields: part.fields.map(field => field.field),
      }))),
      expectedSyncLogId: held.sync_log_id ?? 0,
    };
  }
  // A held card always names its run; the card type is shared with the arrival,
  // whose run can be null, so the null is turned back into "not sent".
  if (held) return { expectedSyncLogId: held.sync_log_id ?? undefined };
  if (contents) return { contentsOnly: true };
  return {};
}

/** Names in a sentence: "A", "A and B", "A, B and C". */
function listed(names: string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** A list the request leaves out where it would be empty, since an empty one is refused. */
function nonEmpty<T>(list: T[]): T[] | undefined {
  return list.length > 0 ? list : undefined;
}

/**
 * What the one button will actually do, said on the button.
 *
 * One card-level button, because publishing an object is one act at the
 * endpoint: naming no contents applies the held fields, marks the row read
 * *and* releases every unread point and work under it. Everything narrower is
 * a row's own answer (#524), so the button says it takes everything.
 */
function publishLabel(group: GatedGroup, sectioned: boolean, changesOnly: boolean): string {
  // The arrival's yes lets it into the kind that brought it (#2703).
  if (group.arrival) return 'Let it in';
  // On a card two kinds ask on, the button reaches its own section alone.
  if (sectioned && group.sharedBy) {
    return group.sharedBy.filter(run => run.proposesAll).length > 1
      ? `Publish what ${sharedKinds(group)} propose alike`
      : 'Publish the place’s own facts';
  }
  if (sectioned) return `Publish everything ${sectionKind(group)} asks`;
  // A card of proposed values alone answers in its table's words (#2222).
  if (changesOnly) return CHANGE_ANSWERS.useAll;
  return 'Publish everything on this card';
}

/**
 * The line after a no: what is now kept out, and where it comes back from. A
 * kept-out arrival is one object; turned-down contents are counted, since the
 * card counted them.
 */
function keptOutOutcomeFor(
  item: ReviewQueueItem,
  arrival: boolean,
  data: Partial<Awaited<ReturnType<typeof refuseContents>>> | undefined,
): string {
  const { name } = item;
  if (arrival && seenIn(item).length > 0) {
    return `${name} kept out of ${item.kind_name}. Readers still see it under ${kindList(seenIn(item))}, and it `
      + 'comes back from the kept-out list at the foot of this page.';
  }
  if (arrival) {
    return `${name} kept out. It stays hidden, and comes back from the kept-out list at the `
      + 'foot of this page.';
  }
  const points = data?.locationsRefused ?? 0;
  const works = data?.treasureLinksRefused ?? 0;
  const parts = [
    points > 0 ? plural(points, 'unread point') : null,
    works > 0 ? plural(works, 'unread work') : null,
  ].filter(Boolean).join(' and ');
  // The re-placement a refused point calls for — it counts toward no region
  // now — where it failed: named for an admin, through the same helper every
  // other placement line uses.
  const stale = data?.placementFailed
    ? ` ${name} could not be re-placed into ${worldViewList(data.placementFailedWorldViews)}. Tell an admin.`
    : '';
  // Where they come back from, said in the line that put them there (#859): the
  // list is collapsed at the foot of this page and nothing else shows them.
  return `${parts || 'Nothing'} under ${name} turned down. They stay hidden and are no longer `
    + `asked about. They come back from the turned-down list at the foot of this page.${stale}`;
}

/**
 * What the door that let an arrival into its kind says, in words, for the
 * claim above its question; and whether it was a guide's or a list's mark,
 * which the fold answers with those marks and the bar they open. Only the
 * arrival's own kind's whys: the place's other kinds' doors do not answer
 * this question.
 */
function arrivalDoor(group: GatedGroup, item: ReviewQueueItem): { claimed?: string; byAMark: boolean } {
  const kindWhys = (item.admission_whys ?? []).filter(({ kindId }) => kindId === group.arrival?.kind_id);
  const claimed = group.sharedBy || kindWhys.length === 0
    ? undefined
    : kindWhys.map(({ why }) => admissionLine(why, { name: item.name }).text).join(' ');
  return { claimed, byAMark: kindWhys.some(({ why }) => why.code === 'admitted-by-a-mark') };
}

/**
 * The kinds readers already see a place in through another membership — the
 * Capitoline Museums as an art museum, while an Archaeology run's arrival waits
 * (#1264). Empty where the arrival is the whole place.
 */
function seenIn(arrival: ReviewQueueItem): string[] {
  return arrival.seen_in ?? [];
}

function kindList(kinds: string[]): string {
  return kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]}` : kinds[0];
}

/** The held works whose time at the museum is asked, and every part with that field left out. */
function splitLeftWorks(parts: readonly HeldPart[]): { leftWorks: HeldPart[]; otherParts: HeldPart[] } {
  const isPeriods = (field: { field: string }) => field.field === LINK_PERIODS_FIELD;
  return {
    leftWorks: parts.filter(part => part.kind === 'treasures' && part.fields.some(isPeriods)),
    otherParts: parts
      .map(part => (part.kind === 'treasures' ? { ...part, fields: part.fields.filter(field => !isPeriods(field)) } : part))
      .filter(part => part.fields.length > 0),
  };
}

/** The selection that answers one work's time at the museum, by the pair its record names it with. */
function periodsOf(part: HeldPart): HeldSelectionPart {
  return { kind: part.kind, ref: part.item.ref, name: part.item.name, fields: [LINK_PERIODS_FIELD] };
}

/**
 * The line under the section: when a held change was read and that readers see
 * none of it meanwhile (#2700), or what doing nothing means for an arrival or
 * unread contents.
 */
function footNote(group: GatedGroup, heldFields: readonly ProposedField[]): string {
  const { held } = group;
  // Each arrival by its own run's day, never the card's newest question (#2703).
  if (group.arrival) return arrivalFoot(group.arrival.first_asked_at, seenIn(group.arrival));
  if (!held) return 'The object itself is already visible. Publishing releases only what has arrived under it.';
  return footLine(heldFields, {
    firstAsked: askedSince(held) ? held.first_asked_at : null,
    readers: 'Readers see none of this until you publish.',
  });
}
