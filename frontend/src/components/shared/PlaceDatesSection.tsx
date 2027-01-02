/**
 * The curate dialog's Dates section (#2649, mock C4): when the place was
 * built, when and how it ended, when it was rebuilt, and whose word that is;
 * for an institution, when it was founded, which a curator sets, changes or
 * takes off here (`FoundingEdit`, #3174).
 * A curator answers the place's standing here, a dated fact as the others
 * (`useDatedFact`, #3353): a gone place still stands, its end is another
 * day or word, or a standing place no longer stands. Beside each start of the
 * standing, *Change…* says whether the place was built or opened then (#3355). Each act asks its reason
 * from a pop-up list (#863) and is recorded by a button that says so (#2676), and the curator's dates are kept: a later run
 * that reads other dates asks first, on the review page.
 *
 * A kind that holds a standing of its own, a run's that differs from the
 * place's or a curator's word on that kind, has its dates under the place's
 * (#3093): the Serapeum of Alexandria, its ruins standing, is no longer there
 * in Places of worship, and *It still stands* there opens that kind's dates
 * again, the place's left as they are; *It no longer stands* there ends them
 * again through the same form as the place's.
 *
 * A kind that reads a start of its own, Monuments & memorials or Art Museums,
 * has its row: when the place became what the kind offers it as, which a
 * curator sets, changes or takes off (`KindStarts`, #3133); its dates are not
 * listed again under it where they are no more than that start. The place's
 * uses, its ruins and its spans not in worship have rows of one kind
 * (`DatedFactRows`), and all of these are corrected in one form (#3353).
 */

import { Alert, Box, Button, Divider, Link, Stack, Typography } from '@mui/material';
import { datedFactReasons, type DatedFact } from '@tyr/shared/datedFacts';
import type { HeldDatedFact, Period } from '../../api/datedFacts';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { HelpHint } from '../curation/HelpHint';
import { ReasonedButton } from './ReasonPick';
import { periodDateWords, placeDateRows, standingRows, type PeriodDate } from './periodWords';
import { FoundingEdit } from './FoundingEdit';
import { PastPositionsRows } from './PastPositionsRows';
import { DatedFactRows } from './DatedFactRows';
import { KindStarts } from './KindStarts';
import { useDatedFact, useDatedFacts, type DatedFactProps } from './useDatedFact';

interface Props extends DatedFactProps {
  /** The names of the kinds the place is offered in, which a kind's start lists the place's lists by (`KindStarts`). */
  kindNames?: ReadonlyMap<number, string>;
}

/**
 * A period list as the section's two-column lines, in a place's words or a
 * kind's ("Opened", "Closed"); the place's with its founding first ("Founded
 * 1830", #3174), and no "Built 1830" where its standing starts on it.
 * `edit` changes the word of a start of the place's own (`DateRow.starts`).
 */
function DateRows({ periods, of = 'place', founded = null, edit }: {
  periods: HeldDatedFact['periods']; of?: 'place' | 'kind'; founded?: PeriodDate | null; edit?: (start: Period) => void;
}) {
  const rows = of === 'place' ? placeDateRows(periods, founded) : standingRows(periods, of);
  return (
    <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0, alignItems: 'baseline' }}>
      {rows.map((row) => (
        <Box key={`${row.label}-${row.when}`} sx={{ display: 'contents' }}>
          <Typography component="dt" variant="body2" color="text.secondary">{row.label}</Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0 }}>
            {row.when}
            {edit && row.starts && (
              <Button size="small" variant="text" aria-label={`Change the start of ${row.when}`} sx={{ ml: 0.5, py: 0 }} onClick={() => edit(row.starts!)}>
                Change…
              </Button>
            )}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

type StandingEdit = ReturnType<typeof useDatedFact>;

/** Whether the standing has ended: its last period has, the only one that may still hold. */
const isGone = (standing: HeldDatedFact) => standing.periods.at(-1)?.ended === true;

/**
 * What a curator answers of a standing, the place's or a kind's (`where`,
 * " in Archaeology"): one that ended still stands, with a reason and no form,
 * and one that holds has ended, in the form.
 */
function StandingAnswers({ standing, edit, where = '' }: { standing: HeldDatedFact; edit: StandingEdit; where?: string }) {
  const last = standing.periods.at(-1) ?? null;
  if (!isGone(standing)) {
    return <Button size="small" variant="outlined" disabled={edit.busy} onClick={() => edit.open(standing, last)}>It no longer stands{where}…</Button>;
  }
  return (
    <ReasonedButton
      label={`It still stands${where}`} heading="Why?" reasons={datedFactReasons('stood', 'change', true, false)} size="small" disabled={edit.busy}
      onRecord={(reasonCode, note) => edit.save(standing, last, { ended: false, until: null }, { reasonCode, note })}
    />
  );
}

/**
 * Each kind that holds a standing of its own, with its dates in a kind's
 * words: a kind the place is no longer there in is taken back here, and one
 * it stands in is ended here. A curator whose scope does not reach the kind's
 * source reads its dates alone. `startKinds` are the kinds that read a start
 * of their own.
 */
function KindStandings({ kinds, startKinds, edit }: {
  kinds: readonly HeldDatedFact[]; startKinds: readonly (number | undefined)[]; edit: StandingEdit;
}) {
  // A kind whose dates are one open period from its start says no more than its start's row
  // (`KindStarts`): its dates are not listed again, but its end is still recorded here.
  const startOnly = (kind: HeldDatedFact) => startKinds.includes(kind.of?.kindId) && kind.periods.length === 1 && !isGone(kind);
  return kinds.filter((kind) => !startOnly(kind) || kind.of?.canAnswer).map((kind) => (
    <Box key={kind.of?.kindId} sx={{ mt: startOnly(kind) ? 0.5 : 1.5 }}>
      {!startOnly(kind) && (
        <>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>
            In {kind.of?.kindName}{isGone(kind) ? ': no longer there' : ''}
          </Typography>
          <DateRows periods={kind.periods} of="kind" />
          {kind.byCurator && <Typography variant="caption" color="text.secondary">Set by a curator</Typography>}
        </>
      )}
      {kind.of?.canAnswer && <Box sx={{ mt: 0.5 }}><StandingAnswers standing={kind} edit={edit} where={` in ${kind.of.kindName}`} /></Box>}
    </Box>
  ));
}

/** A source named as the thing that was read, opened in a new tab where it has an address. */
function ReadFromLink({ href, words, name }: { href: string | null; words: string; name: string }) {
  return href ? <Link href={href} target="_blank" rel="noopener noreferrer">{words}: {name}</Link> : <>{words}</>;
}

/**
 * Whose word the place's dates are: the source they were read from, with its
 * item of the place, or a curator's. A start read from the place's Wikipedia
 * article (#3477) names the article: in the source's stead where the place has
 * no other date, else on a line of its own under it.
 */
function DatesCredit({ standing: { readFrom, byCurator, periods }, founded, name }: {
  standing: HeldDatedFact; founded: PeriodDate | null; name: string;
}) {
  if (!readFrom && !byCurator) return null;
  const start = periods.at(-1)?.from;
  const article = safeHref(start?.article?.url ?? null);
  const startAlone = periods.length === 1 && !founded;
  const from = readFrom && (article && startAlone
    ? <ReadFromLink href={article} words="From Wikipedia" name={name} />
    : <ReadFromLink href={safeHref(readFrom.item ? wikidataItemUrl(readFrom.item) : null)} words={`From ${readFrom.source}`} name={name} />);
  return (
    <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
      {from ?? 'Set by a curator'}{from && byCurator && ', confirmed by a curator'}
      {start && article && !startAlone && (
        // Two links one under the other stand 24 px apart, so each can be pressed alone (WCAG 2.2, 2.5.8).
        <Box sx={{ mt: 0.75 }}><ReadFromLink href={article} words={`${periodDateWords(start)} from Wikipedia`} name={name} /></Box>
      )}
    </Typography>
  );
}

export function PlaceDatesSection({ kindNames, ...props }: Props) {
  const { read: facts, unread } = useDatedFacts(props.experienceId);
  const edit = useDatedFact('stood', props);
  // A founding words the standing beside it, so the dates wait for the read: never "Built 1830" and then "Founded 1830".
  if (!facts.isFetched) return null;
  const factsOf = (fact: DatedFact) => (unread ? [] : facts.data?.facts.filter((one) => one.fact === fact) ?? []);
  const founded = factsOf('founded').at(0)?.periods.at(0)?.from ?? null;
  const [place, ...kinds] = factsOf('stood');

  return (
    <>
      <Divider sx={{ my: 2 }} />
      <Stack direction="row" alignItems="center" spacing={0.5}>
        <Typography variant="subtitle2">Dates</Typography>
        <HelpHint label="what happens to these dates" text="A later run that reads other dates asks you on the review page." />
      </Stack>
      {place && !place.source && !founded
        ? <Typography variant="body2" color="text.secondary">No dates recorded.</Typography>
        : <DateRows periods={place?.periods ?? []} founded={founded} edit={place && !edit.busy ? (start) => edit.open(place, start, true) : undefined} />}
      {place && <DatesCredit standing={place} founded={founded} name={props.name} />}
      {unread && (
        <Alert severity="error" sx={{ mt: 1 }} action={<Button size="small" onClick={() => facts.refetch()}>Try again</Button>}>
          Could not read all of its dates.
        </Alert>
      )}
      <KindStarts {...props} placeBegan={place?.periods.at(-1)?.from ?? null} kindNames={kindNames} />
      <KindStandings kinds={kinds} startKinds={factsOf('began').map((one) => one.of?.kindId)} edit={edit} />
      <DatedFactRows fact="used" {...props} />
      {/* The sites it stood at before (#2893), which lists of past years draw it at. */}
      <PastPositionsRows {...props} />
      {/* When it stood in ruins (#3135), and when a place of worship was not in worship (#3254): conditions, never an end, which the card says. */}
      <DatedFactRows fact="ruined" {...props} />
      <DatedFactRows fact="secular" {...props} />
      {edit.refused}
      <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
        {place && <StandingAnswers standing={place} edit={edit} />}
        {place && isGone(place) && (
          <Button size="small" variant="text" disabled={edit.busy} onClick={() => edit.open(place, place.periods.at(-1)!)}>Change the end…</Button>
        )}
        <FoundingEdit {...props} />
      </Stack>
      {edit.form}
    </>
  );
}
