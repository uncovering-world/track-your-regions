/**
 * The curate dialog's Dates section (#2649, mock C4): when the place was
 * built, when and how it ended, when it was rebuilt, and whose word that is;
 * for an institution, when it was founded, which a curator sets, changes or
 * takes off here (`FoundingEdit`, #3174).
 * A curator answers the place's standing here, through its own endpoint
 * (`setExperienceStanding`): a gone place still stands, its end is another
 * day or word, or a standing place no longer stands. Each act asks its reason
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

import { useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Link, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GONE_REASON_CODES, PERIOD_CORRECTION_REASON_CODES, STANDS_REASON_CODES } from '@tyr/shared/curationLog';
import type { DatedFact } from '@tyr/shared/datedFacts';
import { MEMBERSHIP_ENDING, PLACE_ENDINGS, ENDING_WORDS, type PlaceEnding } from '@tyr/shared/lifetime';
import { fetchExperienceStanding, setExperienceStanding, type PlaceStanding } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { HelpHint } from '../curation/HelpHint';
import { ReasonedButton, ReasonPick, type PickedReason } from './ReasonPick';
import { chosenDay, DayChoice, NOTHING_TYPED, type DayPick, type PickedDay } from './DayChoice';
import { placeDateRows, standingRows, type PeriodDate } from './periodWords';
import { FoundingEdit } from './FoundingEdit';
import { PastPositionsRows } from './PastPositionsRows';
import { DatedFactRows } from './DatedFactRows';
import { KindStarts } from './KindStarts';
import { useDatedFacts } from './useDatedFact';

/** How a place's standing may end, in the order the list offers them; a kind's closing is not among them. */
export type PlaceEndingChoice = Exclude<PlaceEnding, 'closed'>;
/** A reason the end form offers: a correction's where the place is gone already, else a *gone*'s. */
type EndReason = (typeof PERIOD_CORRECTION_REASON_CODES)[number] | (typeof GONE_REASON_CODES)[number];

export const PLACE_ENDING_CHOICES = PLACE_ENDINGS.filter((ending): ending is PlaceEndingChoice => ending !== MEMBERSHIP_ENDING);
/** How a kind's standing may end: as a place's, or closed, as the Rodin Gallery closed as a museum in 2016. */
const KIND_ENDING_CHOICES: readonly PlaceEnding[] = [MEMBERSHIP_ENDING, ...PLACE_ENDING_CHOICES];

/** The "How it ended" pop-up list: the place's endings (`choices`, a kind's where it is a kind's end), and none known (''). */
export function EndingChoice<E extends PlaceEnding = PlaceEndingChoice>({ value, onChange, choices }: {
  value: E | ''; onChange: (ending: E | '') => void; choices?: readonly E[];
}) {
  return (
    <TextField
      select size="small" label="How it ended" value={value} sx={{ maxWidth: 220 }}
      onChange={(e) => onChange(e.target.value as E | '')}
    >
      {(choices ?? (PLACE_ENDING_CHOICES as readonly PlaceEnding[] as readonly E[])).map((ending) => <MenuItem key={ending} value={ending}>{ENDING_WORDS[ending]}</MenuItem>)}
      <MenuItem value="">Not known</MenuItem>
    </TextField>
  );
}

interface Props {
  experienceId: number;
  name: string;
  /** The names of the kinds the place is offered in, which a kind's start lists the place's lists by (`KindStarts`). */
  kindNames?: ReadonlyMap<number, string>;
  /** The region the curator has open, which the log names (#863). */
  regionId?: number | null;
  /** After an answer landed: the caller refreshes what shows the place. */
  onAnswered: () => void;
}

/**
 * A period list as the section's two-column lines, in a place's words or a
 * kind's ("Opened", "Closed"); the place's with its founding first ("Founded
 * 1830", #3174), and no "Built 1830" where its standing starts on it.
 */
function DateRows({ periods, of = 'place', founded = null }: {
  periods: PlaceStanding['periods']; of?: 'place' | 'kind'; founded?: PeriodDate | null;
}) {
  const rows = of === 'place' ? placeDateRows(periods, founded) : standingRows(periods, of);
  return (
    <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0 }}>
      {rows.map((row) => (
        <Box key={`${row.label}-${row.when}`} sx={{ display: 'contents' }}>
          <Typography component="dt" variant="body2" color="text.secondary">{row.label}</Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0 }}>{row.when}</Typography>
        </Box>
      ))}
    </Box>
  );
}

type KindRow = PlaceStanding['kinds'][number];

/**
 * Each kind that holds a standing of its own, with its dates in a kind's
 * words: a kind the place is no longer there in is taken back here, and one
 * it stands in is ended here (`onEnd`, the place's end form). A curator
 * whose scope does not reach the kind's source reads its dates alone.
 * `startKinds` are the kinds that read a start of their own.
 */
function KindStandings({ data, startKinds, busy, onStands, onEnd }: {
  data: PlaceStanding; startKinds: readonly (number | undefined)[]; busy: boolean;
  onStands: (kind: KindRow, reasonCode: (typeof STANDS_REASON_CODES)[number], note?: string) => void;
  onEnd: (kind: KindRow) => void;
}) {
  // A kind whose dates are one open period from its start says no more than its start's row
  // (`KindStarts`): its dates are not listed again, but its end is still recorded here.
  const startOnly = (kind: KindRow) => startKinds.includes(kind.kindId)
    && kind.periods.length === 1 && !kind.periods[0].ended;
  return data.kinds.filter((kind) => !startOnly(kind) || kind.canAnswer).map((kind) => (
    <Box key={kind.kindId} sx={{ mt: startOnly(kind) ? 0.5 : 1.5 }}>
      {!startOnly(kind) && (
        <>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>
            In {kind.kindName}{kind.gone ? ': no longer there' : ''}
          </Typography>
          <DateRows periods={kind.periods} of="kind" />
          {kind.byCurator && <Typography variant="caption" color="text.secondary">Set by a curator</Typography>}
        </>
      )}
      {kind.canAnswer && kind.gone && (
        <Box sx={{ mt: 0.5 }}>
          <ReasonedButton
            label={`It still stands in ${kind.kindName}`} heading="Why?" reasons={STANDS_REASON_CODES} size="small"
            disabled={busy} onRecord={(reasonCode, note) => onStands(kind, reasonCode, note)}
          />
        </Box>
      )}
      {kind.canAnswer && !kind.gone && (
        <Box sx={{ mt: 0.5 }}>
          <Button size="small" variant="outlined" disabled={busy} onClick={() => onEnd(kind)}>
            It no longer stands in {kind.kindName}…
          </Button>
        </Box>
      )}
    </Box>
  ));
}

/**
 * What the end form is about: the place, its end offered from its source, or
 * its standing in one kind (`endOf`), which stands as the form opens and is
 * answered under that kind (`kindId`) with the kind's own `expected`.
 */
function endFormOf(data: PlaceStanding, endOf: KindRow | null, offer: PickedDay | null) {
  if (endOf) {
    return {
      title: `It no longer stands in ${endOf.kindName}`, gone: endOf.gone, offer: null, endings: KIND_ENDING_CHOICES,
      scope: { kindId: endOf.kindId, expected: { gone: endOf.gone } },
    };
  }
  return {
    title: data.gone ? 'Change the end' : 'It no longer stands', gone: data.gone, offer, endings: PLACE_ENDING_CHOICES, scope: {},
  };
}

export function PlaceDatesSection({ experienceId, name, kindNames, regionId, onAnswered }: Props) {
  const queryClient = useQueryClient();
  const standing = useQuery({
    queryKey: queryKeys.curation.placeStanding(experienceId),
    queryFn: () => fetchExperienceStanding(experienceId),
  });
  const { read: facts, unread } = useDatedFacts(experienceId);
  const [editing, setEditing] = useState(false);
  // The kind whose end the form records; none for the place's own.
  const [endOf, setEndOf] = useState<KindRow | null>(null);
  const [pick, setPick] = useState<DayPick>('other');
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [ending, setEnding] = useState<PlaceEnding | ''>('');
  const [why, setWhy] = useState<PickedReason<EndReason> | null>(null);

  const answer = useMutation({
    mutationFn: (body: Parameters<typeof setExperienceStanding>[1]) => setExperienceStanding(experienceId, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeStanding(experienceId) });
      setEditing(false);
      onAnswered();
    },
  });

  const data = standing.data;
  // A founding words the standing beside it, so the dates wait for both: never "Built 1830" and then "Founded 1830".
  if (!data || !facts.isFetched) return null;
  const factsOf = (fact: DatedFact) => facts.data?.facts.filter((one) => one.fact === fact) ?? [];
  const founded = factsOf('founded').at(0)?.periods.at(0)?.from ?? null;
  const last = data.periods.at(-1);
  const offer: PickedDay | null = data.gone && last?.until && last.until.span === null
    ? { year: last.until.year, month: last.until.month, day: last.until.day }
    : null;
  const base = { ...(regionId ? { regionId } : {}), expected: { gone: data.gone } };
  const form = endFormOf(data, endOf, offer);
  const until = chosenDay(pick, form.offer, typed);
  const sourceHref = safeHref(data.item ? wikidataItemUrl(data.item) : null);

  const openKindEnd = (kind: KindRow) => {
    setEndOf(kind);
    setPick('other');
    setTyped(NOTHING_TYPED);
    setEnding('');
    setWhy(null);
    setEditing(true);
  };
  const openEnd = () => {
    setEndOf(null);
    setPick(offer ? 'source' : 'other');
    setTyped(NOTHING_TYPED);
    setEnding(data.gone && last?.ending && last.ending !== MEMBERSHIP_ENDING ? last.ending as PlaceEndingChoice : '');
    setWhy(null);
    setEditing(true);
  };

  return (
    <>
      <Divider sx={{ my: 2 }} />
      <Stack direction="row" alignItems="center" spacing={0.5}>
        <Typography variant="subtitle2">Dates</Typography>
        <HelpHint label="what happens to these dates" text="A later run that reads other dates asks you on the review page." />
      </Stack>
      {data.periods.length === 0 && !founded && !unread
        ? <Typography variant="body2" color="text.secondary">No dates recorded.</Typography>
        : <DateRows periods={data.periods} founded={founded} />}
      {data.source && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
          {sourceHref ? <Link href={sourceHref} target="_blank" rel="noopener noreferrer">From {data.source}: {name}</Link> : `From ${data.source}`}
          {data.byCurator && ', confirmed by a curator'}
        </Typography>
      )}
      {!data.source && data.byCurator && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>Set by a curator</Typography>
      )}
      {unread && (
        <Alert severity="error" sx={{ mt: 1 }} action={<Button size="small" onClick={() => facts.refetch()}>Try again</Button>}>
          Could not read all of its dates.
        </Alert>
      )}
      <KindStarts
        experienceId={experienceId} name={name} placeBegan={last?.from ?? null} kindNames={kindNames} regionId={regionId} onAnswered={onAnswered}
      />
      <KindStandings
        data={data} startKinds={factsOf('began').map((one) => one.of?.kindId)} busy={answer.isPending}
        onStands={(kind, reasonCode, note) => answer.mutate({
          ...base, kindId: kind.kindId, expected: { gone: kind.gone }, answer: 'stands', reasonCode, ...(note ? { note } : {}),
        })}
        onEnd={openKindEnd}
      />
      <DatedFactRows fact="used" experienceId={experienceId} name={name} regionId={regionId} onAnswered={onAnswered} />
      {/* The sites it stood at before (#2893), which lists of past years draw it at. */}
      <PastPositionsRows experienceId={experienceId} name={name} regionId={regionId} onAnswered={onAnswered} />
      {/* When it stood in ruins (#3135), and when a place of worship was not in worship (#3254): conditions, never an end, which the card says. */}
      <DatedFactRows fact="ruined" experienceId={experienceId} name={name} regionId={regionId} onAnswered={onAnswered} />
      <DatedFactRows fact="secular" experienceId={experienceId} name={name} regionId={regionId} onAnswered={onAnswered} />
      {answer.isError && !editing && (
        <Alert severity="error" sx={{ mt: 1 }}>Could not change it: {(answer.error as Error).message}</Alert>
      )}
      <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
        {data.gone ? (
          <>
            <ReasonedButton
              label="It still stands" heading="Why?" reasons={STANDS_REASON_CODES} size="small"
              disabled={answer.isPending}
              onRecord={(reasonCode, note) => answer.mutate({ ...base, answer: 'stands', reasonCode, ...(note ? { note } : {}) })}
            />
            <Button size="small" variant="text" onClick={openEnd}>Change the end…</Button>
          </>
        ) : (
          <Button size="small" variant="outlined" onClick={openEnd}>It no longer stands…</Button>
        )}
        <FoundingEdit experienceId={experienceId} name={name} regionId={regionId} onAnswered={onAnswered} />
      </Stack>

      <Dialog open={editing} onClose={() => setEditing(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{form.title}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>{name}</Typography>
          <Stack spacing={2}>
            <DayChoice
              label="Ended on" offer={form.offer} source={form.offer ? { href: sourceHref, name } : null}
              pick={pick} onPick={setPick} typed={typed} onType={setTyped} withEra
            />
            <EndingChoice value={ending} onChange={setEnding} choices={form.endings} />
            <ReasonPick
              label={form.gone ? 'Why does it differ from the source?' : 'Why?'}
              reasons={form.gone ? PERIOD_CORRECTION_REASON_CODES : GONE_REASON_CODES}
              value={why} onChange={setWhy} disabled={answer.isPending}
            />
            <Typography variant="caption" color="text.secondary">
              Your date stays. A later run that reads otherwise asks you first.
            </Typography>
            {answer.isError && <Alert severity="error">Could not change it: {(answer.error as Error).message}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(false)}>Cancel</Button>
          <Button
            variant="contained" disabled={answer.isPending || until === undefined || !why}
            onClick={() => why && answer.mutate({
              ...base, ...form.scope, answer: 'gone', reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}),
              until: until ?? null, ending: ending === '' ? null : ending,
            })}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
