/**
 * What an arrival in a kind, or a refusal of one, was read as, as a table (#2703, the maintainer's
 * mock of 2026-12-01): Field | Read | Read from. The Statue of Liberty in
 * Seattle reads "Kind | Public art · Sculpture | Wikidata, instance of",
 * "Why it is in | In as one of the best known places around it · 3 sculptures
 * within 10 km | the kind's rule" and "Location | 47.5795, -122.4106 · on the
 * map | Wikidata, coordinates" (the catalogue's, where another kind offers the
 * place too). The answers follow the table, and one line under them says the
 * day its own run brought it and who sees it meanwhile (`arrivalFoot`).
 *
 * The neighbours link opens the crowded-city window over its type, where the
 * places it was measured against are listed (#2282). A place no run measured
 * says so in that cell, in the words the window uses (`circleLine`). Under the
 * claim, open by default, the kind's rule as tests (`RuleTests`, #2179).
 */

import { useState } from 'react';
import { Link as RouterLink } from 'react-router';
import { Box, Link } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import type { AdmissionFigures } from '../../api/admissionFigures';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { fetchKindRule } from '../../api/kindRule';
import { queryKeys } from '../../api/queryKeys';
import { crowdedPlaceUrl } from '../../utils/appUrl';
import { kindWithType, typeNoun } from '../../utils/experienceTypes';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { OutlineCredit } from '../shared/OutlineCredit';
import { PointPreviewDialog } from '../shared/PointPreviewDialog';
import { circleLine } from './crowding/crowdingWords';
import { HelpHint } from './HelpHint';
import { kindRuleWords } from './kindRuleWords';
import { ReadFold, type ReadRow } from './ReadFold';
import { RuleTests } from './ruleTests/RuleTests';
import { hasTests } from './ruleTests/ruleTestWords';

/** A kind's rule moves only with a run, so a session reads it once a kind, not once a card. */
const RULE_STALE_MS = 10 * 60_000;

const SMALL = { fontSize: 13, color: 'text.secondary' } as const;

/** A day as the card's foot says it: "3 Nov 2026". */
function dayWords(iso: string): string | null {
  const day = new Date(iso);
  if (Number.isNaN(day.getTime())) return null;
  return day.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * The line under an arrival's answers: the day it arrived, where the queue
 * dated it, and who sees it until a curator lets it in. "Readers see it only
 * under Art Museums" where another kind already offers it (#1264).
 */
export function arrivalFoot(arrivedAt: string | null | undefined, seenIn: readonly string[]): string {
  const day = arrivedAt ? dayWords(arrivedAt) : null;
  const kinds = seenIn.length > 1 ? `${seenIn.slice(0, -1).join(', ')} and ${seenIn.at(-1)}` : seenIn[0];
  const readers = seenIn.length > 0
    ? `Readers see it only under ${kinds} until it is let in.`
    : 'Nobody but a curator sees it until it is let in.';
  return day ? `Arrived ${day}. ${readers}` : readers;
}

/** The item's Wikidata page at one of its statements, with the statement in words; plain words where the place has no item. */
function WikidataSource({ item, property, words }: { item: string; property: string; words: string }) {
  const page = wikidataItemUrl(item);
  if (!page) return <Box component="span" sx={SMALL}>{words}</Box>;
  return (
    <>
      <Link href={`${page}#${property}`} target="_blank" rel="noopener noreferrer" underline="hover">Wikidata</Link>
      <Box component="span" sx={{ ...SMALL, display: 'block' }}>{words}</Box>
    </>
  );
}

/** How many of its type stand around it, opening the window that lists them; nothing until a run measured it. */
function Around({ item }: { item: ReviewQueueItem }) {
  const { crowding, membership_id: membershipId } = item;
  if (!crowding?.measured || membershipId == null) return null;
  const words = `${crowding.around} ${typeNoun(item.kind_id, item.kind_type, crowding.around)} within ${crowding.radiusKm} km`;
  return <Link component={RouterLink} to={crowdedPlaceUrl(membershipId)} underline="hover">{words}</Link>;
}

/** Why the rule let it in, with the neighbours it was measured against. */
function WhyItIsIn({ item, claimed }: { item: ReviewQueueItem; claimed: string | null }) {
  const circle = item.crowding ? circleLine(item, item.crowding) : null;
  return (
    <>
      {/* A cell, not a sentence: the claim's full stop goes, and the neighbours follow it. */}
      {claimed?.replace(/\.$/, '')}
      {claimed && item.crowding?.measured && <Box component="span" sx={SMALL}> · </Box>}
      <Around item={item} />
      {circle && <Box component="span" sx={{ ...SMALL, display: 'block', mt: 0.25 }}>{circle}</Box>}
    </>
  );
}

function RuleSource({ kindId, kindName }: { kindId: number; kindName: string }) {
  const rule = useQuery({
    queryKey: queryKeys.curation.kindRule(kindId),
    queryFn: () => fetchKindRule(kindId),
    staleTime: RULE_STALE_MS,
  });
  const words = kindRuleWords(rule.data, kindId, kindName);
  return (
    <Box component="span" sx={{ ...SMALL, display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
      the kind’s rule
      {words && <HelpHint text={words} label={`how ${kindName} decides`} />}
    </Box>
  );
}

/** The point, to four decimals (about 11 m), and the way to it on the map. */
function Where({ item, onMap }: { item: ReviewQueueItem; onMap: () => void }) {
  const { latitude, longitude } = item;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  return (
    <>
      {`${latitude.toFixed(4)}, ${longitude.toFixed(4)}`}
      <Box component="span" sx={SMALL}> · </Box>
      <Link component="button" type="button" underline="hover" onClick={onMap} sx={{ verticalAlign: 'baseline' }}>on the map</Link>
    </>
  );
}

/**
 * Whose point the location row shows: the ground's, OpenStreetMap's or a Commons file's, where the place's own outline
 * or line took its coordinate (ADR-0235); else the catalogue's where another kind may have brought it
 * or a curator pinned it; else this record's, Wikidata's.
 */
function WhereFrom({ item }: { item: ReviewQueueItem }) {
  if (item.pin_from) {
    return (
      <Box component="span" sx={SMALL}>
        {`its ${item.pin_from} · ${item.pin_commons ? '' : '© OpenStreetMap contributors'}`}
        {item.pin_commons && <OutlineCredit commons={item.pin_commons} />}
      </Box>
    );
  }
  if ((item.seen_in ?? []).length > 0) return <Box component="span" sx={SMALL}>the catalogue</Box>;
  return <WikidataSource item={item.external_id} property="P625" words="coordinates" />;
}

/**
 * A place in a kind as the rule read it, the table an arrival's and a refusal's
 * cards share: its kind and type, why the rule let it in or kept it out, and
 * where it stands.
 */
export function PlaceFacts({ item, why }: {
  item: ReviewQueueItem;
  /** Why the rule let it in or kept it out; none where nothing is recorded. */
  why: ReadRow | null;
}) {
  const [showMap, setShowMap] = useState(false);
  const hasPoint = typeof item.latitude === 'number' && typeof item.longitude === 'number';
  const rows: ReadRow[] = [{
    label: 'Kind',
    cells: [kindWithType(item.kind_id, item.kind_name, item.kind_type)],
    source: <WikidataSource item={item.external_id} property="P31" words="instance of" />,
  }];
  if (why) rows.push(why);
  if (hasPoint) {
    rows.push({
      label: 'Location',
      cells: [<Where key="where" item={item} onMap={() => setShowMap(true)} />],
      source: <WhereFrom item={item} />,
    });
  }
  return (
    <>
      <ReadFold folded={false} columns={['Read']} rows={rows} />
      {hasPoint && (
        <PointPreviewDialog
          open={showMap}
          onClose={() => setShowMap(false)}
          name={item.name}
          latitude={item.latitude as number}
          longitude={item.longitude as number}
          placesOf={[item.id]}
        />
      )}
    </>
  );
}

export function ArrivalFacts({ item, claimed, figures }: {
  /** The arrival: its kind and type, its point and how crowded its city is. */
  item: ReviewQueueItem;
  /** What the door that let it in says, in words; null where no door's reason is recorded. */
  claimed: string | null;
  /** The rule's tests, which the row opens into; the claim alone until they come. */
  figures?: AdmissionFigures;
}) {
  const why: ReadRow | null = claimed || item.crowding || hasTests(figures)
    ? {
      label: 'Why it is in',
      cells: [(
        <RuleTests
          key="why"
          summary={<WhyItIsIn item={item} claimed={claimed} />}
          figures={figures}
          name={item.name}
          membershipId={item.membership_id ?? null}
          kind={{ id: item.kind_id, name: item.kind_name, type: item.kind_type }}
        />
      )],
      source: <RuleSource kindId={item.kind_id} kindName={item.kind_name} />,
    }
    : null;
  return <PlaceFacts item={item} why={why} />;
}
