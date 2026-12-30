/**
 * A kind's place and a World Heritage site that hold one Wikidata item
 * (#2126, ADR-0218 decision 14): the pair card's question when the item, not
 * a name or a distance, proposed the pair. The item proposes the question and
 * never answers it: Khajuraho's item is the temple group's, Baalbek's the
 * city's and the Mausoleum of the First Qin Emperor's the tomb's, and the
 * three take three different answers. A place made of parts no list gives,
 * a group Wikidata's statements or a curator made, is named by its kind
 * instead, with nothing of UNESCO: "Archaeology's Catacombs of Rome".
 *
 * The review cards' one head names the kind's place (`ItemHeader`). Under it,
 * the table of what was read, open, every row naming its source: the item
 * (Wikidata), this place and its outline (OpenStreetMap, credited under the
 * table), the site, its parts and where this pin stands among them (UNESCO),
 * and how many of the parts this place's kind holds too. Then the question,
 * "What are Places of worship's Khajuraho Group of Monuments and the World
 * Heritage site to each other?", and four answers with none coloured, and
 * "Not sure". A pick only chooses: each opens one step that says what is now
 * and what is after the save, and ends in one button that says what it
 * records, "Save: the same group". *The same place as one of its parts* first
 * asks which part. "Not sure" writes nothing and moves on.
 */

import { useState, type ReactNode } from 'react';
import { Box, Button, Card, CardContent, Link, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';

import { answerMergeProposals, type AnswerMergeProposalsBody } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { formatDayMonth } from '../../utils/dateFormat';
import { typeWordFor, withArticle } from '../../utils/experienceTypes';
import { distanceLabel } from '../../utils/moveDescription';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { DenseThumbnail } from '../shared/DenseThumbnail';
import { extentLabel } from '../shared/ExtentLine';
import { OutlineCredit } from '../shared/OutlineCredit';
import { ChoiceButton, NotSure, saveLabel } from '../shared/ReasonPick';
import { ReadFold, type ReadRow } from './ReadFold';
import { ItemHeader } from './queueCard';
import { isMadeOfLives, placeInSentence } from '@tyr/shared/commemorates';
import { commonsDataPage } from '@tyr/shared/outlineCredits';
import { SentenceWithPlaces } from '../shared/PlaceTitle';

type Pair = NonNullable<ReviewQueueItem['merge_group']>['pairs'][number];
type Shared = NonNullable<Pair['sharedItem']>;
type Part = Shared['parts'][number];
type Picked = AnswerMergeProposalsBody['answers'][number]['answer'];
type OnDone = (message?: string) => void;

const QUIET = { fontSize: 13, color: 'text.secondary' } as const;
const STEP_TEXT = { fontSize: 14 } as const;
/** A site of this many parts or fewer names each in the table; one of more says where this pin stands among them. */
const PARTS_NAMED = 5;
const OSM_COPYRIGHT = 'https://www.openstreetmap.org/copyright';

/** An outside page, as the table's source cell: "Wikidata ↗". */
function Source({ href, children }: { href: string | null; children: ReactNode }) {
  if (!href) return null;
  return <Link href={href} target="_blank" rel="noopener noreferrer">{children} ↗</Link>;
}

/** The site's page on the World Heritage list, and its table of parts. */
function unescoPage(ref: string | null, parts = false): string | null {
  const number = ref && /^(\d+)/.exec(ref)?.[1];
  if (!number) return null;
  return `https://whc.unesco.org/en/list/${number}${parts ? '/maps/' : ''}`;
}

function places(n: number): string {
  return `${n.toLocaleString()} ${n === 1 ? 'place' : 'places'}`;
}

/** Two names a reader takes for one: the same letters, whatever the case and the spaces. */
function sameName(a: string, b: string): boolean {
  const fold = (name: string) => name.toLocaleLowerCase().replace(/\s+/g, ' ').trim();
  return fold(a) === fold(b);
}

/** Where a part stands to this place, in the words of the table and the pick. */
function partFromPin(part: Part): string {
  if (part.sameOutline) return 'Drawn by the same outline as this place';
  if (part.holdsPin) return 'Its outline holds this pin';
  return part.distanceM === null ? 'No pin to measure from' : `${distanceLabel(part.distanceM)} from its pin`;
}

/** Where this pin stands among many parts: inside one, or how far from the nearest. */
function pinAmongParts(shared: Shared): string | null {
  const inside = shared.parts.find(part => part.holdsPin || part.sameOutline);
  if (inside) return `Inside one of them, ${placeInSentence(inside.name)}`;
  const measured = shared.parts.flatMap(part => (part.distanceM === null ? [] : [part.distanceM]));
  return measured.length ? `${distanceLabel(Math.min(...measured))} from the nearest` : null;
}

/** "In Places of worship, as a temple, with one pin": this place in the table's words. */
function thisPlace(item: ReviewQueueItem, shared: Shared): string {
  const type = item.kind_type ? `, as ${withArticle(typeWordFor(item.kind_id, item.kind_type).toLowerCase())}` : '';
  const pin = shared.placeHasPin && shared.placeAreaKm2 === null ? ', with one pin' : '';
  return `In ${item.kind_name}${type}${pin}`;
}

/** This place in the question, by its kind: "Archaeology’s Baalbek"; a place whose title is made of lives by what happened there. */
function ownTitle(item: ReviewQueueItem): string {
  return isMadeOfLives(item.name) ? placeInSentence(item.name) : `${item.kind_name}’s ${item.name}`;
}

/** Whether UNESCO lists the place made of parts, which the card then calls the World Heritage site. */
function listed(shared: Shared): boolean {
  return shared.wholeRef !== null;
}

/** "the site", or for a place made of parts no list gives, "the group". */
function siteNoun(shared: Shared): string {
  return listed(shared) ? 'site' : 'group';
}

/** The question's name for it: "the World Heritage site Baalbek", or "Archaeology’s Catacombs of Rome". */
function siteTitle(item: ReviewQueueItem, shared: Shared): string {
  if (!listed(shared)) return shared.wholeKinds[0] ? `${shared.wholeKinds[0]}’s ${shared.wholeName}` : shared.wholeName;
  return sameName(item.name, shared.wholeName) ? 'the World Heritage site' : `the World Heritage site ${shared.wholeName}`;
}

/** The site's parts: how many and how far apart, then each by name, or for many, where this pin stands among them. */
function partRows(shared: Shared, source: ReactNode): ReadRow[] {
  const atMost = shared.parts.length > 2 ? ' at most' : '';
  const spread = shared.partsSpreadM === null ? '' : `, ${distanceLabel(shared.partsSpreadM)} apart${atMost}`;
  const rows: ReadRow[] = [{ label: 'Its parts', cells: [`${places(shared.parts.length)}${spread}`], source }];
  if (shared.parts.length > PARTS_NAMED) {
    const pin = pinAmongParts(shared);
    return pin ? [...rows, { label: 'Where this pin stands', cells: [pin] }] : rows;
  }
  return [...rows, ...shared.parts.map(part => ({
    label: <Box component="span" sx={{ fontWeight: 500, pl: 1.75, whiteSpace: 'normal' }}>{part.name}</Box>,
    cells: [partFromPin(part)],
    source,
  }))];
}

/** "6 of its parts, each waiting for a curator": the parts this place's kind holds too. */
function alsoInKind(shared: Shared): string {
  const waiting = shared.partsInKindWaiting;
  if (waiting === 0) return `${shared.partsInKind} of its parts`;
  if (waiting === shared.partsInKind) return `${shared.partsInKind} of its parts, each waiting for a curator`;
  return `${shared.partsInKind} of its parts, ${waiting} waiting for a curator`;
}

/** The table of what was read, open: one row per fact, each with its source linked. */
function ReadTable({ item, pair, shared }: { item: ReviewQueueItem; pair: Pair; shared: Shared }) {
  const wikidata = <Source href={wikidataItemUrl(shared.item)}>Wikidata</Source>;
  const unesco = <Source href={unescoPage(shared.wholeRef)}>UNESCO</Source>;
  const unescoParts = <Source href={unescoPage(shared.wholeRef, true)}>UNESCO</Source>;
  const about = [shared.label, shared.description].filter(Boolean).join(', ');
  const rows: ReadRow[] = [
    { label: 'The item they share', cells: [about || shared.item], source: wikidata },
    { label: 'This place', cells: [thisPlace(item, shared)], source: wikidata },
  ];
  const outlined = shared.placeAreaKm2 !== null && shared.placeOutline !== null;
  // A curator's outline from a Commons file carries that file's credit (ADR-0354).
  const commons = shared.placeOutline !== null && shared.placeOutlineLicence !== null
    ? { file: shared.placeOutline, licence: shared.placeOutlineLicence } : null;
  if (outlined) {
    rows.push({
      label: 'Its outline',
      cells: [`One area of ${extentLabel(shared.placeAreaKm2!)}`],
      source: commons
        ? <Source href={commonsDataPage(commons.file)}>Wikimedia Commons</Source>
        : <Source href={`https://www.openstreetmap.org/${shared.placeOutline}`}>OpenStreetMap</Source>,
    });
  }
  rows.push({
    label: listed(shared) ? 'The World Heritage site' : 'The group of places',
    cells: [`${shared.wholeName}, shown by its parts`],
    source: unesco,
  });
  rows.push(...partRows(shared, unescoParts));
  if (shared.partsInKind > 0) rows.push({ label: `Also in ${item.kind_name}`, cells: [alsoInKind(shared)] });
  const seen = sameName(item.name, shared.wholeName) ? 'two cards with this name' : 'two cards that say nothing of each other';
  return (
    <ReadFold
      folded={false}
      columns={['Read']}
      rows={rows}
      footer={(
        <Typography sx={{ ...QUIET, mt: 0.75 }}>
          Read {formatDayMonth(pair.proposedAt)}. Until you answer, visitors see {seen}.
          {outlined && !commons && (
            <> <Link href={OSM_COPYRIGHT} target="_blank" rel="noopener noreferrer" color="inherit">© OpenStreetMap contributors</Link></>
          )}
          {outlined && commons && <> The outline is from <OutlineCredit commons={commons} />.</>}
        </Typography>
      )}
    />
  );
}

/** One part of the site, chosen as the one this place is the same place as: `MemberRow`'s look. */
function PartChoice({ part, chosen, busy, onChoose }: { part: Part; chosen: boolean; busy: boolean; onChoose: () => void }) {
  return (
    <Box
      sx={{
        display: 'flex', gap: 1.25, alignItems: 'flex-start', p: 1.25, borderBottom: 1, borderColor: 'divider',
        '&:last-of-type': { borderBottom: 0 },
        bgcolor: (theme) => (chosen ? alpha(theme.palette.primary.main, 0.06) : undefined),
      }}
    >
      <DenseThumbnail imageUrl={part.imageUrl} title={part.name} credit={part.imageCredit} reserve />
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{part.name}</Typography>
        {part.ref && <Typography variant="caption" color="text.secondary" display="block">UNESCO lists it as {part.ref}</Typography>}
        <Typography variant="caption" color="text.secondary" display="block">{partFromPin(part)}</Typography>
      </Box>
      <Button size="small" variant="outlined" color="inherit" disabled={busy} aria-pressed={chosen} onClick={onChoose}
        sx={{ textTransform: 'none', flexShrink: 0 }}>
        {chosen ? 'Chosen' : 'Choose'}
      </Button>
    </Box>
  );
}

/** What is now and what is after the save, as a table under the answer. */
function NowAfter({ rows }: { rows: [string, string, string][] }) {
  return (
    <ReadFold
      folded={false}
      field=""
      columns={['Now', 'After you save']}
      rows={rows.map(([label, now, after]) => ({ label, cells: [now, after] }))}
    />
  );
}

/** The step under the picked answer: what it changes, and for the third, which part. */
function Step({ item, shared, picked, part, busy, onChoose }: {
  item: ReviewQueueItem; shared: Shared; picked: Picked; part: Part | null; busy: boolean; onChoose: (part: Part) => void;
}) {
  const n = shared.parts.length;
  const noun = siteNoun(shared);
  // UNESCO lists the parts it has a line for; a curator's part is counted beside them.
  const named = listed(shared) ? shared.parts.filter(part => part.ref).length : n;
  const lister = listed(shared) ? 'UNESCO lists' : 'it holds';
  const undo = <Typography sx={STEP_TEXT}>You can undo it from its history.</Typography>;
  if (picked === 'one') {
    return (
      <>
        <NowAfter rows={[
          ['Cards', '2, one in each kind', '1, listed in both kinds'],
          ['On the map', shared.placeHasPin ? `This pin, and the ${noun}’s ${n} parts` : `The ${noun}’s ${n} parts`, `The ${noun}’s ${n} parts`],
          ['A visit here', 'Counts on this card', `Counts on the ${noun}`],
        ]} />
        <Typography sx={STEP_TEXT}>
          The {listed(shared) ? 'World Heritage site' : 'group'}’s entry stays, and this one folds into it. The {noun} keeps its
          count over its {n} parts, such as “1 of {n}”.
        </Typography>
        {undo}
      </>
    );
  }
  if (picked === 'part_of') {
    return (
      <>
        <NowAfter rows={[
          ['Its card', `Says nothing of the ${noun}`, `Reads “Part of ${shared.wholeName}”`],
          ['On the map', 'Its own pin', 'Its own pin'],
          ['A visit here', 'Counts on this card', `Counts on this card and on the ${noun}`],
        ]} />
        <Typography sx={STEP_TEXT}>
          It is not one of the {named} parts {lister}, but the {noun} counts it with them: {n + 1} places.
        </Typography>
        {undo}
      </>
    );
  }
  if (picked === 'one_with_part') {
    const older = part && part.id < item.id;
    const stays = older ? 'This place folds into the part’s entry, the older.' : 'The part’s entry folds into this one, the older.';
    return (
      <>
        <Typography component="h4" sx={{ fontSize: 16, fontWeight: 500 }}>The same place as which part?</Typography>
        <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
          {shared.parts.map(one => (
            <PartChoice key={one.id} part={one} chosen={part?.id === one.id} busy={busy} onChoose={() => onChoose(one)} />
          ))}
        </Box>
        {part && (
          <>
            <NowAfter rows={[
              ['On the map', part.sameOutline ? 'Two places on one outline' : 'Two pins', 'One place'],
              ['Listed in', `${item.kind_name} for this place, the ${noun} for the part`, `Both, as one of the ${noun}’s ${n} parts`],
              ['A visit here', 'Counts on this card', `Counts on this card and as 1 of the ${noun}’s ${n}`],
            ]} />
            <Typography sx={STEP_TEXT}>{stays}</Typography>
            {undo}
          </>
        )}
      </>
    );
  }
  return (
    <>
      <Typography sx={STEP_TEXT}>The two stay apart, and this question is not asked again.</Typography>
      <Typography sx={STEP_TEXT}>You can take it back from its history.</Typography>
    </>
  );
}

/** What Save records, in the button's words. */
function savedWords(picked: Picked, shared: Shared, part: Part | null): string | null {
  if (picked === 'one') return 'the same group';
  if (picked === 'part_of') return `a part of ${shared.wholeName}`;
  if (picked === 'one_with_part') return part && `the same place as ${placeInSentence(part.name)}`;
  return 'unrelated';
}

/** The answer in the quiet line's words, once the card steps aside. */
function saidWords(picked: Picked, shared: Shared, part: Part | null): string {
  if (picked === 'one') return `The same group as ${shared.wholeName}`;
  if (picked === 'part_of') return `Made a part of ${shared.wholeName}`;
  if (picked === 'one_with_part') return `The same place as ${part ? placeInSentence(part.name) : 'one of its parts'}`;
  return `Unrelated to ${shared.wholeName}`;
}

/** What the answer sends: the pair, and the part where the answer names one. */
function answerOf(item: ReviewQueueItem, pair: Pair, picked: Picked, part: Part | null): AnswerMergeProposalsBody['answers'][number] {
  if (picked === 'part_of') return { proposalId: pair.proposalId, answer: picked, partId: item.id };
  if (picked === 'one_with_part') return { proposalId: pair.proposalId, answer: picked, withPartId: part!.id };
  return { proposalId: pair.proposalId, answer: picked };
}

const ANSWERS: [Picked, string][] = [
  ['one', 'The same group'],
  ['part_of', 'A part of it'],
  ['one_with_part', 'The same place as one of its parts'],
  ['two', 'Unrelated'],
];

/**
 * The question of one pair the item proposed. `settles` says whether its
 * answer is the card's last, so the card steps aside; a card with near pairs
 * besides stays on them. "Not sure" calls `onSkip`; without it there is none.
 */
export function SharedItemQuestion({ item, pair, settles, onDone, onSkip }: {
  item: ReviewQueueItem; pair: Pair; settles: boolean; onDone: OnDone; onSkip?: () => void;
}) {
  const shared = pair.sharedItem;
  const [picked, setPicked] = useState<Picked | null>(null);
  const [part, setPart] = useState<Part | null>(null);
  const answering = useReviewAnswer({ placeId: item.id, onDone });
  if (!shared) return null;
  const busy = answering.busy;
  const ask = `What are ${ownTitle(item)} and ${siteTitle(item, shared)} to each other?`;
  const save = () => {
    if (!picked || (picked === 'one_with_part' && !part)) return;
    answering.press({
      send: async () => {
        const data = await answerMergeProposals(item.id, [answerOf(item, pair, picked, part)]);
        // A pair refused with nothing written is a refusal, and the card comes back with its reason.
        const refused = data.refused.find(one => !data.merged.some(merged => merged.proposalId === one.proposalId));
        if (refused) throw new Error(refused.error);
        return data;
      },
      said: settles ? saidWords(picked, shared, part) : undefined,
      outcome: data => (data.refused.length > 0 ? `${placeInSentence(item.name, 'start')}: ${data.refused[0].error}` : undefined),
    });
  };
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={item} />
        <ReadTable item={item} pair={pair} shared={shared} />
        <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mt: 2, mb: 1 }}><SentenceWithPlaces sentence={ask} names={[item.name, shared.wholeName]} /></Typography>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap role="group" aria-label={ask}>
          {ANSWERS.map(([answer, words]) => (
            <ChoiceButton key={answer} on={picked === answer} disabled={busy} onClick={() => setPicked(answer)}>{words}</ChoiceButton>
          ))}
          <NotSure onSkip={onSkip} busy={busy} />
        </Stack>
        {!picked && answering.refusal && <Box sx={{ mt: 2 }}><AnswerRefusal reason={answering.refusal} /></Box>}
        {picked && (
          <Stack spacing={1.5} sx={{ mt: 2, pt: 1.75, borderTop: 1, borderColor: 'divider' }}>
            <Step item={item} shared={shared} picked={picked} part={part} busy={busy} onChoose={setPart} />
            <AnswerRefusal reason={answering.refusal} />
            <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
              <AnswerButton variant="contained" busy={busy} disabled={picked === 'one_with_part' && !part} onClick={save}>
                {saveLabel(savedWords(picked, shared, part))}
              </AnswerButton>
            </Box>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
