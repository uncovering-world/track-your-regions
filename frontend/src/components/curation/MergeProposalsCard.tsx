/**
 * Near places the pass proposed as one place (#1249, ADR-0046 decisions 2 to
 * 4), asked about as a group (#2829): every place an open pair joins to
 * another, shown alike, and none of them the card's own. Dzordzor's chapel and
 * its site's two list lines are three places at Dzordzor, and one answer
 * covers the three: the chapel and the main chapel are one place, and the
 * village stays apart.
 *
 * The frame is the review cards' (`TimeProposalCard`): the head, "3 places at
 * Dzordzor", with what they are and where; the table of the places, open; a
 * quiet line of how the pass found them and what Jev reads; then the question
 * and its answers, none coloured, and "Not sure". A pick only chooses: *All
 * apart* and *All one place* open a step with one button that says what it
 * records; *Some are one place…* opens a menu per place, offering only the
 * places it has an open pair with (`mergeGroup.ts`). Which record keeps its id
 * is the merge's rule and is not asked. What is written stays per pair.
 *
 * Where the deployment asks Jev (#1249, ADR-0087), what Jev makes of a pair is
 * said in grey, under the menu of the later of its two places, never chosen
 * for the curator; where both places claim one Wikidata item and Jev calls
 * them two places, it says Jev disagrees with that evidence instead.
 *
 * A pair one Wikidata item proposed (#2126) is its own question, asked first
 * (`SharedItemQuestion`); the group is asked once it is answered or set
 * aside.
 */

import { Fragment, useState, type ReactNode } from 'react';
import { Box, Card, CardContent, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { answerMergeProposals, suggestMergeProposals, type MergeProposalsAnswered, type MergeProposalSuggestions } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { distanceLabel } from '../../utils/moveDescription';
import { plural } from '../../utils/plural';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { AnswerChoice, NotSure, saveLabel } from '../shared/ReasonPick';
import { JevReading, levelNode, readingLevel } from './JevReading';
import { GroupOnMap, GroupPlacesTable } from './MergeGroupPlaces';
import { SharedItemQuestion } from './SharedItemQuestion';
import {
  groupHead, joinsPartsOfOneWhole, pairAnswers, partnersOf, partsOfOneWhole, picksAmong, savedWords, shownPick, withPick,
  type GroupPair, type GroupPlace, type MergeGroup, type PlacePick, type Picks,
} from './mergeGroup';

type Judgement = MergeProposalSuggestions['suggestions'][number];
type Choice = 'apart' | 'one' | 'some';

const QUIET = { fontSize: 13, color: 'text.secondary' } as const;
const QUESTION = 'Which of these are one place?';
const CHOICES: ReadonlyArray<{ value: Choice; label: string }> = [
  { value: 'apart', label: 'All apart' },
  { value: 'one', label: 'All one place' },
  { value: 'some', label: 'Some are one place…' },
];

/** What a menu value names: a place of its own, the same place as another, a part of another. */
function pickValue(pick: PlacePick): string {
  if (pick.kind === 'same') return `same:${pick.other}`;
  if (pick.kind === 'part') return `part:${pick.of}`;
  return 'own';
}

function pickOf(value: string): PlacePick {
  const [kind, id] = value.split(':');
  if (kind === 'same') return { kind: 'same', other: Number(id) };
  if (kind === 'part') return { kind: 'part', of: Number(id) };
  return { kind: 'own' };
}

/** The picks an answer stands for: every place the same as the first, none, or what the menus say. */
function picksFor(choice: Choice | '', places: readonly GroupPlace[], menus: Picks): Picks {
  if (choice === 'some') return menus;
  if (choice !== 'one') return new Map();
  return new Map(places.slice(1).map(place => [place.id, { kind: 'same', other: places[0].id } as PlacePick]));
}

/** "The main chapel (Dzordzor) and The Baran village (Dzordzor) are parts of …, so they stay two places." */
function partsWords(parts: readonly GroupPlace[]): ReactNode {
  const names = parts.map(part => <strong key={part.id}>{part.name}</strong>);
  const listed = names.flatMap((name, i) => i === 0 ? [name] : [i === names.length - 1 ? ' and ' : ', ', name]);
  return <>{listed} are parts of <strong>{parts[0].partOf!.name}</strong>, so they stay {names.length === 2 ? 'two' : 'separate'} places.</>;
}

/** "Places of worship · World Heritage Sites (Armenian Monastic Ensembles of Iran)": what the places are, each said once. */
function kindsWords(places: readonly GroupPlace[]): string {
  const said = new Set<string>();
  for (const place of places) {
    for (const kind of place.kinds) said.add(kind);
    const whole = place.partOf;
    if (whole) said.add(whole.kinds.length > 0 ? `${whole.kinds.join(', ')} (${whole.name})` : `Part of ${whole.name}`);
  }
  return [...said].join(' · ');
}

/** "West Azarbaijan, Iran": where the group stands, its narrowest two regions, the broadest left off. */
function regionWords(item: ReviewQueueItem): string {
  const all = item.region_names ?? [];
  const top = item.top_region_names ?? [];
  const narrowestFirst = [...top.filter(name => all.includes(name)), ...all.filter(name => !top.includes(name))].reverse();
  return narrowestFirst.slice(0, Math.min(2, Math.max(1, narrowestFirst.length - 1))).join(', ');
}

/** How the pass found the group's near pairs, in one sentence. */
function nearWords(pairs: readonly GroupPair[]): string {
  const named = pairs.filter(pair => pair.foundBy !== 'outline');
  if (named.length === 0) return 'Found by an outline they share.';
  const reach = distanceLabel(Math.max(...named.map(pair => pair.reachM)));
  return named.length < pairs.length
    ? `Found by names alike within ${reach}, and by an outline they share.`
    : `Found by names alike within ${reach}.`;
}

/**
 * A pair a Wikidata part statement found, whatever the distance (ADR-0259):
 * "Wikidata says Antonine Wall is part of Frontiers of the Roman Empire, 125 km
 * from its nearest place."
 */
function statementWords(pair: GroupPair, statement: NonNullable<GroupPair['statement']>, nameOf: (id: number) => string): ReactNode {
  const whole = pair.placeA === statement.partId ? pair.placeB : pair.placeA;
  return <>Wikidata says <strong>{nameOf(statement.partId)}</strong> is part of <strong>{nameOf(whole)}</strong>, {distanceLabel(pair.distanceM)} from its nearest place.</>;
}

/** How the pass found the group: its near pairs in one sentence, and each statement's pair in one of its own. */
function foundWords(pairs: readonly GroupPair[], nameOf: (id: number) => string): ReactNode[] {
  const near = pairs.filter(pair => !pair.statement);
  const stated = pairs.flatMap(pair => pair.statement ? [statementWords(pair, pair.statement, nameOf)] : []);
  return near.length > 0 ? [nearWords(near), ...stated] : stated;
}

/**
 * What Jev makes of a pair, naming the other place in bold (#3081): names such
 * as "Hadrian's Wall in wall mile 0, section between Eastfield Avenue and
 * Tumulus Avenue" carry words a sentence's own could be taken for.
 */
function judgementWords(judgement: Judgement, other: string): ReactNode {
  const name = <strong>{other}</strong>;
  if (judgement.judgement === 'one') return <>the same place as {name}</>;
  if (judgement.judgement === 'two') return <>a place apart from {name}</>;
  return <>one a part of the other, with {name}</>;
}

/** Jev's readings in the quiet line: one named, its two places in bold (#3081), more counted, each said beside its place under the menus. */
function jevWords(readings: ReadonlyArray<{ pair: GroupPair; judgement: Judgement }>, nameOf: (id: number) => string): ReactNode {
  if (readings.length === 0) return null;
  if (readings.length > 1) return `Jev reads ${plural(readings.length, 'pair')}: each is said under its place in “Some are one place…”.`;
  const [{ pair, judgement }] = readings;
  const what = { one: 'one place', two: 'two places', part_of: 'one a part of the other' }[judgement.judgement];
  return <>Jev reads <strong>{nameOf(pair.placeA)}</strong> and <strong>{nameOf(pair.placeB)}</strong> as {what}, {readingLevel(judgement.confidence) === 'sure' ? 'sure' : 'leaning'}.</>;
}

/**
 * Whether Jev's reading contradicts the card's own hard evidence: both places
 * claim one Wikidata item as their own, and Jev calls them two places.
 */
function contradictsEvidence(a: GroupPlace, b: GroupPlace, judgement: Judgement): boolean {
  return Boolean(a.wikidataItem) && a.wikidataItem === b.wikidataItem && a.itemClaimed && b.itemClaimed
    && judgement.judgement === 'two' && readingLevel(judgement.confidence) !== 'unknown';
}

/** What the curator is told where a part of the save did not land. */
function outcomeOf(head: string, result: MergeProposalsAnswered): string | undefined {
  // A pair in both lists was merged and its answer not recorded: one pair, said once.
  const merged = new Set(result.merged.map(one => one.proposalId));
  const refused = result.refused.filter(one => !merged.has(one.proposalId));
  const unrecorded = result.refused.filter(one => merged.has(one.proposalId));
  const said: string[] = [];
  if (refused.length > 0) said.push(`${plural(refused.length, 'pair')} not saved. ${refused[0].error}`);
  // The backend's own words say the merge stood: "Merged, but the answer could not be recorded: …".
  if (unrecorded.length === 1) said.push(unrecorded[0].error);
  else if (unrecorded.length > 1) said.push(`${plural(unrecorded.length, 'merged pair')}, answers not recorded. ${unrecorded[0].error}`);
  return said.length > 0 ? `${head}: ${said.join(' ')}` : undefined;
}

/** One place's menu: a place of its own, or the same place as, or a part of, a place it has a pair with. */
function PlaceMenu({ place, partners, sameAs, nameOf, value, busy, onPick, reading }: {
  place: GroupPlace; partners: readonly number[]; sameAs: readonly number[]; nameOf: (id: number) => string; value: string;
  busy: boolean; onPick: (pick: PlacePick) => void; reading: ReactNode;
}) {
  return (
    <Stack direction="row" spacing={1.5} alignItems="flex-start" useFlexGap flexWrap="wrap">
      <Typography sx={{ fontSize: 14, flex: '0 1 15rem', pt: 1, minWidth: 0 }}>{place.name}</Typography>
      <Box sx={{ flex: '1 1 18rem', minWidth: 0 }}>
        <TextField
          select size="small" fullWidth disabled={busy} value={value}
          slotProps={{ htmlInput: { 'aria-label': `What ${place.name} is` } }}
          onChange={(event) => onPick(pickOf(event.target.value))}
        >
          <MenuItem value="own">A place of its own</MenuItem>
          {sameAs.map(id => <MenuItem key={`same:${id}`} value={`same:${id}`}>The same place as {nameOf(id)}</MenuItem>)}
          {partners.map(id => <MenuItem key={`part:${id}`} value={`part:${id}`}>A part of {nameOf(id)}</MenuItem>)}
        </TextField>
        {reading && <Box sx={{ mt: 0.25 }}>{reading}</Box>}
      </Box>
    </Stack>
  );
}

/** The group's question and the step its pick opens. */
function GroupCard({ item, group, onDone, onSkip }: {
  item: ReviewQueueItem; group: MergeGroup; onDone: (message?: string) => void; onSkip?: () => void;
}) {
  const { places, pairs } = group;
  // No answer is pressed for the curator: an exact group opens unanswered like any other.
  const [choice, setChoice] = useState<Choice | ''>('');
  const [picks, setPicks] = useState<Picks | null>(null);
  const head = groupHead(group);
  const nameOf = (id: number) => places.find(place => place.id === id)?.name ?? `#${id}`;

  // Jev's judgement, where this deployment asks Jev (#1249): shown, never chosen for the curator. Keyed
  // by the pairs as the question is built from them, so a pair measured anew asks again.
  const asked = JSON.stringify(pairs.map(pair => [
    pair.proposalId, nameOf(pair.placeA), nameOf(pair.placeB), pair.distanceM, pair.nameSimilarity, pair.exact, pair.matchedWords,
  ]));
  const { data: judged } = useQuery({
    queryKey: queryKeys.experience.mergeProposalSuggestions(item.id, asked),
    queryFn: () => suggestMergeProposals(item.id),
    staleTime: 300_000,
    retry: false,
  });
  const judgementOf = (proposalId: number) => judged?.suggestions.find(one => one.proposalId === proposalId);
  const readings = pairs.flatMap(pair => {
    const judgement = judgementOf(pair.proposalId);
    return judgement && readingLevel(judgement.confidence) !== 'unknown' ? [{ pair, judgement }] : [];
  });

  const answering = useReviewAnswer({ placeId: item.id, onDone });
  const busy = answering.busy;
  // A refetch that took a place out of the group, or closed a pair, drops the picks it emptied.
  const shownPicks: Picks = picksAmong(picks ?? new Map(), places, pairs);
  // Two parts of one whole stay two places: no answer offers to make them one.
  const parts = partsOfOneWhole(places);
  const choices = parts.length > 0 ? CHOICES.filter(answer => answer.value !== 'one') : CHOICES;
  const sameAs = (placeId: number) => partnersOf(placeId, pairs).filter(other => {
    const shown = shownPick(placeId, shownPicks);
    return (shown.kind === 'same' && shown.other === other) || !joinsPartsOfOneWhole(places, shownPicks, placeId, other);
  });
  // Every menu opens on a place of its own: neither an exact pair nor Jev's reading is chosen for the curator (ADR-0087).
  const pickWhat = (next: Choice) => setChoice(next);
  const chosen = picksFor(choice, places, shownPicks);
  const recorded = savedWords(places, chosen);
  const save = () => {
    if (!choice) return;
    const answers = pairAnswers(places, pairs, chosen);
    answering.press({
      send: () => answerMergeProposals(item.id, answers),
      said: recorded.charAt(0).toUpperCase() + recorded.slice(1),
      outcome: data => outcomeOf(head, data),
    });
  };

  // A reading stands under the menu of the later of its two places, naming the other.
  const readingUnder = (place: GroupPlace): ReactNode => {
    const mine = readings.filter(({ pair }) => Math.max(pair.placeA, pair.placeB) === place.id);
    if (mine.length === 0) return null;
    return mine.map(({ pair, judgement }) => {
      const other = places.find(one => one.id === Math.min(pair.placeA, pair.placeB))!;
      return (
        <JevReading
          key={pair.proposalId} confidence={judgement.confidence}
          words={levelNode(judgement.confidence, judgementWords(judgement, other.name))}
          disagrees={contradictsEvidence(place, other, judgement)}
        />
      );
    });
  };

  // Sentences, each closed by its own full stop, set side by side with a space between.
  const found = [...foundWords(pairs, nameOf), jevWords(readings, nameOf)].filter(Boolean)
    .map((sentence, index) => <Fragment key={index}>{index > 0 && ' '}{sentence}</Fragment>);
  return (
    <Card variant="outlined">
      <CardContent>
        <Box sx={{ mb: 1.5 }}>
          <Typography component="h2" sx={{ fontSize: 18, fontWeight: 600, lineHeight: 1.3 }}>{head}</Typography>
          <Typography sx={{ ...QUIET, mt: 0.25 }}>{[kindsWords(places), regionWords(item)].filter(Boolean).join(' · ')}</Typography>
          <GroupOnMap group={group} head={head} />
        </Box>
        <GroupPlacesTable group={group} footer={<Typography sx={{ ...QUIET, mt: 0.75 }}>{found}</Typography>} />
        <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mt: 2, mb: 1 }}>{QUESTION}</Typography>
        <AnswerChoice label={QUESTION} value={choice} onChange={pickWhat} answers={choices} disabled={busy}>
          <NotSure onSkip={onSkip} busy={busy} sx={{ ml: 'auto' }} />
        </AnswerChoice>
        {parts.length > 0 && <Typography sx={{ ...QUIET, mt: 0.75 }}>{partsWords(parts)}</Typography>}
        {!choice && <Box sx={{ mt: 2 }}><AnswerRefusal reason={answering.refusal} /></Box>}
        {choice && (
          <Stack spacing={1.25} sx={{ mt: 2, pt: 1.75, borderTop: 1, borderColor: 'divider' }}>
            {choice === 'some' && places.map(place => (
              <PlaceMenu
                key={place.id} place={place} partners={partnersOf(place.id, pairs)} sameAs={sameAs(place.id)} nameOf={nameOf} busy={busy}
                value={pickValue(shownPick(place.id, shownPicks))} reading={readingUnder(place)}
                onPick={pick => setPicks(withPick(shownPicks, place.id, pick))}
              />
            ))}
            <AnswerRefusal reason={answering.refusal} />
            <Stack direction="row" justifyContent="flex-end">
              <AnswerButton variant="contained" busy={busy} onClick={save}>{saveLabel(recorded)}</AnswerButton>
            </Stack>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The card of near places: the questions one item proposed first, then the
 * group. "Not sure" on a question one item proposed sets it aside while the
 * card has more to ask, and calls `onSkip` on its last.
 */
export function MergeProposalsCard({ item, onDone, onSkip }: {
  item: ReviewQueueItem;
  onDone: (message?: string) => void;
  onSkip?: () => void;
}) {
  const [setAside, setSetAside] = useState<number[]>([]);
  const group = item.merge_group;
  const pairs = group?.pairs ?? [];
  const near = pairs.filter(pair => !pair.sharedItem);
  const shared = pairs.find(pair => pair.sharedItem && !setAside.includes(pair.proposalId));
  if (shared) {
    const more = pairs.some(pair => pair !== shared && !setAside.includes(pair.proposalId));
    return (
      <SharedItemQuestion
        key={shared.proposalId} item={item} pair={shared} settles={!more} onDone={onDone}
        onSkip={more ? () => setSetAside(aside => [...aside, shared.proposalId]) : onSkip}
      />
    );
  }
  if (!group || near.length === 0) return null;
  return <GroupCard item={item} group={{ ...group, pairs: near }} onDone={onDone} onSkip={onSkip} />;
}
