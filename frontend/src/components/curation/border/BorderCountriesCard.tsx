/**
 * The border card (#2135, mock M1): a place whose country placement leaves to
 * a curator: a source names a country its pin is not in (Tel Dan, in GADM's
 * Lebanon, named Israel; the Maiden Tower, in the Caspian Sea, named
 * Azerbaijan).
 *
 * The review cards' one head names the place (`ItemHeader`). Under it, the
 * table of what was read, open: the countries each source names, where its pin
 * is, and how far the other country's region is, with the countries it counts
 * in until a curator answers. Then the question and its answers: "Which
 * country is Dan in? [Israel] [Lebanon] [Not sure]". A
 * pick only chooses: it opens what the answer changes, now and after the save,
 * a region menu where a country chosen has several near its pin ("Golan · 84 m
 * from its pin", "HaZafon · 431 m from its pin"), how the curator knows, and
 * one button that records it: "Save: Israel, in HaZafon". "Not sure" writes
 * nothing and moves on. The answer is taken back from the place's history.
 */

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, Link, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { COUNTRY_REASON_CODES } from '@tyr/shared/curationLog';

import { answerBorderCountries, type BorderQuestion, type BorderQuestionChoicesItem } from '../../../api/curation';
import type { ReviewQueueItem } from '../../../api/reviewQueue';
import { ApiError } from '../../../api/fetchUtils';
import { useReviewAnswer } from '../../../hooks/useReviewAnswer';
import { formatDayMonth } from '../../../utils/dateFormat';
import { distanceLabel } from '../../../utils/moveDescription';
import { invalidateExperiences } from '../../../utils/queryInvalidation';
import { safeHref } from '../../../utils/safeHref';
import { worldViewList } from '../../../utils/worldViewList';
import { identifierHref } from '../../shared/PlaceIdentifiers';
import { AnswerButton, AnswerRefusal } from '../../shared/AnswerButton';
import { AnswerChoice, NotSure, ReasonPick, saveLabel, type PickedReason } from '../../shared/ReasonPick';
import { ReadFold } from '../ReadFold';
import { ItemHeader } from '../queueCard';
import { SAID } from '../selection/answerWords';

type OnDone = (message?: string) => void;
type Reason = (typeof COUNTRY_REASON_CODES)[number];
type Choice = BorderQuestionChoicesItem;
type Source = BorderQuestion['sources'][number];
type Leaf = Choice['leaves'][number];

/** Names as a sentence lists them: "Italy", "Lebanon and Israel", "Italy, Switzerland and France". */
function listed(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** A source's record by its own name and page: "UNESCO ↗", "Wikidata ↗". */
function SourceLink({ source }: { source: Source }) {
  const name = source.scheme === 'whc-site' ? 'UNESCO' : 'Wikidata';
  const scheme = source.scheme === 'whc-site' ? 'whc' : 'wikidata';
  const href = safeHref(identifierHref(scheme, source.externalId));
  if (!href) return <>{name}</>;
  return <Link href={href} target="_blank" rel="noopener noreferrer">{name} ↗</Link>;
}

/** Where its pin is, in words: "In Italy", "In the Caspian Sea". */
function pinWords(pin: BorderQuestion['pin']): string {
  if (!pin) return 'In no region';
  if (pin.country) return `In ${pin.country.name}`;
  return /\b(Sea|Ocean|Gulf|Bay)$/.test(pin.name) ? `In the ${pin.name}` : `In ${pin.name}`;
}

/** The countries it counts in now, its pin's first, from the regions it is in. */
function countsIn(question: BorderQuestion): string[] {
  const names = question.now.flatMap(leaf => (leaf.country ? [leaf.country.name] : []));
  const first = question.pin?.country?.name;
  return [...new Set(first && names.includes(first) ? [first, ...names] : names)];
}

/** "it counts in Italy only", "it counts in Lebanon and Israel", "it counts in no country". */
function countsInWords(question: BorderQuestion): string {
  const names = countsIn(question);
  if (names.length === 0) return 'it counts in no country';
  return names.length === 1 ? `it counts in ${names[0]} only` : `it counts in ${listed(names)}`;
}

/**
 * What was read, open: each source's countries, where its pin is, and how far
 * each other country's nearest region lies. Under it, the day it was read and
 * what readers find meanwhile.
 */
function WhatWeRead({ question }: { question: BorderQuestion }) {
  const map = 'The map';
  const sources = question.sources.map(source => ({
    label: source.countries.length > 1 ? 'Countries' : 'Country',
    cells: [source.countries.map(c => c.name).join(', ')],
    source: <SourceLink source={source} />,
  }));
  const borders = question.choices.filter(choice => !choice.pinned && choice.leaves.length > 0).map(choice => ({
    label: question.pin?.country ? `Border with ${choice.country.name}` : `${choice.country.name}’s shore`,
    cells: [`${distanceLabel(choice.leaves[0].metres)} from its pin`],
    source: map,
  }));
  return (
    <ReadFold
      folded={false}
      columns={['Read']}
      rows={[...sources, { label: 'Its pin', cells: [pinWords(question.pin)], source: map }, ...borders]}
      footer={(
        <Typography color="text.secondary" component="p" sx={{ mt: 0.75, fontSize: 13 }}>
          Read {formatDayMonth(question.askedAt)}. Until you answer, {countsInWords(question)}.
        </Typography>
      )}
    />
  );
}

/** The answers offered: each country, since a source naming a country the pin is not in asks which one it is. */
function answersOf(question: BorderQuestion): Array<{ value: string; label: string }> {
  return question.choices.map(choice => ({ value: String(choice.country.id), label: choice.country.name }));
}

/** The countries an answer chooses. */
function chosenOf(question: BorderQuestion, answer: string): Choice[] {
  return question.choices.filter(choice => String(choice.country.id) === answer);
}

/** A country chosen whose region the curator picks: it has several near its pin, and its pin is in none of them. */
const asksRegion = (choice: Choice) => !choice.pinned && choice.leaves.length > 1;

/** The region a chosen country puts it in: its pin's, the one picked, or the nearest. */
function regionOf(choice: Choice, picked: Record<number, number>): Leaf | undefined {
  return choice.leaves.find(leaf => leaf.id === picked[choice.country.id]) ?? choice.leaves[0];
}

/** "Italy and Switzerland", "Israel, in HaZafon": what Save records. */
function savedWords(chosen: readonly Choice[], picked: Record<number, number>): string {
  return listed(chosen.map(choice => (asksRegion(choice) ? `${choice.country.name}, in ${regionOf(choice, picked)?.name}` : choice.country.name)));
}

/** What is now and what is after the save, as a table under the answer. */
function NowAfter({ question, chosen, picked }: { question: BorderQuestion; chosen: readonly Choice[]; picked: Record<number, number> }) {
  const nowCountries = countsIn(question);
  const nowRegions = question.now.map(leaf => leaf.name);
  const afterRegions = chosen.flatMap(choice => regionOf(choice, picked)?.name ?? []);
  const word = (one: string, many: string, ...sides: string[][]) => (sides.some(side => side.length > 1) ? many : one);
  const countries = chosen.map(choice => choice.country.name);
  return (
    <ReadFold
      folded={false}
      field=""
      columns={['Now', 'After you save']}
      rows={[
        { label: word('Country', 'Countries', nowCountries, countries), cells: [nowCountries.join(', ') || 'None', countries.join(', ')] },
        { label: word('Region', 'Regions', nowRegions, afterRegions), cells: [nowRegions.join(', '), afterRegions.join(', ')] },
      ]}
    />
  );
}

/** A chosen country's regions near its pin, to pick the one it stands in. */
function RegionPick({ choice, value, onChange, disabled }: {
  choice: Choice; value: number | undefined; onChange: (id: number) => void; disabled: boolean;
}) {
  const label = `${choice.country.name}’s region`;
  return (
    <Stack spacing={0.75}>
      <TextField
        select size="small" label={label} value={value ?? ''} disabled={disabled} sx={{ maxWidth: 360 }}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {choice.leaves.map(leaf => (
          <MenuItem key={leaf.id} value={leaf.id}>{leaf.name} · {distanceLabel(leaf.metres)} from its pin</MenuItem>
        ))}
      </TextField>
      <Typography variant="body2" color="text.secondary">
        Choose which of {choice.country.name}’s regions near its pin it stands in.
      </Typography>
    </Stack>
  );
}

/**
 * One card per place asked. "Not sure" calls `onSkip`, which opens the next
 * place; without `onSkip` the card offers none.
 */
export function BorderCountriesCard({ item, onDone, onSkip }: { item: ReviewQueueItem; onDone: OnDone; onSkip?: () => void }) {
  const question = item.border_question;
  const [answer, setAnswer] = useState('');
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [reason, setReason] = useState<PickedReason<Reason> | null>(null);
  const answering = useReviewAnswer({ placeId: item.id, onDone });
  const queryClient = useQueryClient();
  if (!question) return null;
  const busy = answering.busy;
  const chosen = answer ? chosenOf(question, answer) : [];
  const ask = `Which country is ${item.name} in?`;
  const save = () => {
    if (!reason || chosen.length === 0) return;
    const regionIds = chosen.filter(asksRegion).flatMap(choice => regionOf(choice, picked)?.id ?? []);
    answering.press({
      send: () => answerBorderCountries(item.id, {
        countryIds: chosen.map(choice => choice.country.id),
        ...(regionIds.length > 0 ? { regionIds } : {}),
        reasonCode: reason.reasonCode,
        ...(reason.note ? { note: reason.note } : {}),
      }),
      said: SAID.saved,
      outcome: (data) => (data.placementFailed
        ? `${item.name} could not be re-placed into ${worldViewList(data.placementFailedWorldViews)}. Tell an admin.`
        : undefined),
      // Answered elsewhere, or placement moved it since: the queue is read again.
      onRefused: (error) => {
        if (error instanceof ApiError && error.status === 409) invalidateExperiences(queryClient, { experienceId: item.id });
      },
    });
  };
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={item} />
        <WhatWeRead question={question} />
        <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mt: 2, mb: 1 }}>{ask}</Typography>
        <AnswerChoice label={ask} value={answer} onChange={setAnswer} disabled={busy} answers={answersOf(question)}>
          <NotSure onSkip={onSkip} busy={busy} />
        </AnswerChoice>
        {!answer && <AnswerRefusal reason={answering.refusal} />}
        {answer && (
          <Stack spacing={1.75} sx={{ mt: 2, pt: 1.75, borderTop: 1, borderColor: 'divider' }}>
            <NowAfter question={question} chosen={chosen} picked={picked} />
            {chosen.filter(asksRegion).map(choice => (
              <RegionPick
                key={choice.country.id} choice={choice} value={regionOf(choice, picked)?.id} disabled={busy}
                onChange={(id) => setPicked(before => ({ ...before, [choice.country.id]: id }))}
              />
            ))}
            <ReasonPick label="How do you know?" reasons={COUNTRY_REASON_CODES} value={reason} onChange={setReason} disabled={busy} />
            <AnswerRefusal reason={answering.refusal} />
            <Stack direction="row" alignItems="center" justifyContent="flex-end" spacing={2}>
              <Typography variant="body2" color="text.secondary">You can undo it from its history.</Typography>
              <AnswerButton variant="contained" busy={busy} disabled={!reason} onClick={save}>
                {saveLabel(savedWords(chosen, picked))}
              </AnswerButton>
            </Stack>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
