/**
 * The head every review card opens with (#2703): which place the card asks about,
 * in the words a curator judges it by, as data rather than captions.
 *
 * The maintainer's mock of 2026-12-01: the picture with its credit as a © badge
 * (`DenseThumbnail`), then the name at 18 px, a quiet line of what it is, one
 * line of what it is offered as, one row of links and a plain "Counts in" line.
 * The Statue of Liberty's reads "Statue of Liberty (New York) / monument in New
 * York / World Heritage Sites, cultural · Public art, sculpture · Monuments &
 * memorials, monument / Wikidata Q9202 · Wikipedia · Official site ✓ answers ·
 * UNESCO page · On the map · Curate / Counts in North America, United States,
 * New Jersey".
 *
 * Everything is optional in the data and drawn only where present: a few dozen
 * rows carry no picture, and a landmark commonly has no website. An empty frame
 * or a dead link would say the place has something it does not.
 *
 * Where the card is narrow (a phone) the text stacks under the picture, which
 * takes the card's width, read by a container query: the card sits beside the
 * queue's list on a laptop, so the window's width says nothing of the card's.
 */

import { useState, type ReactNode } from 'react';
import { Box, Link, Typography } from '@mui/material';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { extractImageUrl } from '../../utils/imageUrl';
import { plural } from '../../utils/plural';
import { safeHref } from '../../utils/safeHref';
import { typeOptionsFor, typeWordFor } from '../../utils/experienceTypes';
import { DenseThumbnail } from '../shared/DenseThumbnail';
import { DescriptionCreditLine } from '../shared/DescriptionText';
import { PointPreviewDialog } from '../shared/PointPreviewDialog';
import { ReaderEditionBeside } from '../shared/WikipediaArticleLink';
import { wikipediaWords } from '../../utils/wikidataLinks';
import { isWorldHeritageCentreUrl } from '@tyr/shared/links';
import { proposedPoint } from './MoveFact';
import { CheckedWebsite } from './CheckedWebsite';
import { CuratePlaceButton } from './CuratePlaceButton';
import { OtherKindsLine } from './OtherKindsLine';
import { PlaceTitle } from '../shared/PlaceTitle';
import { useArticleLead } from './useArticleLead';
import { PictureClassMark } from './PictureClassMark';
import { SourceId, worldHeritagePartsHref } from './SourceId';

/** A membership as the head names it: its kind and its type within the kind (#2217). */
export interface KindOfCard {
  kind_id: number;
  kind_name: string;
  kind_type: string | null;
}

/**
 * Up to this many regions are read at a glance and shown whole. Past it the head
 * shows the broadest ones, a world view's roots and their children, and folds the
 * rest behind "+N regions" (#2195). Measured on the development catalogue on
 * 2026-10-31: the median place counts in 3 regions, 22 of 5,419 in more than nine,
 * and the Beech Forests in 68.
 */
const REGIONS_READ_WHOLE = 9;

/** Under this width of card the text stacks under the picture. */
const STACKED = '@container (max-width: 520px)';

const QUIET = { fontSize: 13, lineHeight: 1.45, color: 'text.secondary' } as const;

/**
 * How a part is named before its whole, on every card that names one: by the
 * reference the World Heritage list gives the component ("Component 1209-002
 * of …"), and as a part where it has none ("Part of …") (#1250, #2158).
 */
export function partOfLead(componentRef?: string | null): string {
  return componentRef ? `Component ${componentRef} of ` : 'Part of ';
}

/**
 * What the place is made of, where that changes how the card reads: UNESCO 1239's
 * card showed a proposed description of one of the seven housing estates against
 * the site's own, with nothing to say the site had parts. Silent for a single
 * place holding nothing, which is most of the catalogue.
 */
export function madeOfLabel(
  offeredLocations: number | undefined,
  works: number | undefined,
): string | null {
  const parts: string[] = [];
  if ((offeredLocations ?? 0) > 1) parts.push(`made of ${plural(offeredLocations ?? 0, 'place')}`);
  if ((works ?? 0) > 0) parts.push(`holds ${plural(works ?? 0, 'famous work')}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Each kind the place is offered in, with its type where the kind files types:
 * "World Heritage Sites, cultural · Public art, sculpture". A type not set is
 * left out here; the card that asks about the type says so.
 */
export function kindsLine(kinds: readonly KindOfCard[]): string {
  const seen = new Set<string>();
  return kinds.flatMap((kind) => {
    const type = kind.kind_type && typeOptionsFor(kind.kind_id).length > 0
      ? typeWordFor(kind.kind_id, kind.kind_type).toLowerCase()
      : null;
    const words = type ? `${kind.kind_name}, ${type}` : kind.kind_name;
    if (seen.has(words)) return [];
    seen.add(words);
    return [words];
  }).join(' · ');
}

/** The regions in the order a traveller names them: the broadest first, then the narrower ones. */
function regionsInOrder(all: readonly string[], top: readonly string[]): string[] {
  return [...top.filter(name => all.includes(name)), ...all.filter(name => !top.includes(name))];
}

/** One entry of the links row: never broken inside, so the row wraps between entries alone. */
function Entry({ children }: { children: ReactNode }) {
  return <Box component="span" sx={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'baseline', gap: 0.75 }}>{children}</Box>;
}

function OutLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover" sx={{ fontSize: 13 }}>{children}</Link>;
}

/**
 * The serial site the place is a component of, linked to its page on the World
 * Heritage list (#2158) and to the list's table of its parts (#2183), where a
 * lost place, a candidate item or a point placed roughly is decided; the whole
 * opens in its own curation dialog (#2293).
 */
function PartOfLine({ partOf }: { partOf: NonNullable<ReviewQueueItem['part_of']> }) {
  const href = safeHref(partOf.unesco_url);
  const partsHref = safeHref(worldHeritagePartsHref(partOf.unesco_id));
  return (
    <Typography component="div" sx={{ ...QUIET, mt: 0.25 }}>
      {partOfLead(partOf.component_ref)}
      {href ? <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover">{partOf.name}</Link> : partOf.name}
      {partsHref && (
        <>
          {' · '}
          <Link href={partsHref} target="_blank" rel="noopener noreferrer" underline="hover">list of its parts</Link>
        </>
      )}
      {' · '}
      <QuietButton><CuratePlaceButton placeId={partOf.id} name={partOf.name} /></QuietButton>
    </Typography>
  );
}

/** Wikipedia's text is CC BY-SA 4.0, which asks that a reader sees whose it is and under what licence. */
const WIKIPEDIA_TEXT_LICENCE = 'https://creativecommons.org/licenses/by-sa/4.0/';

/**
 * The credit under the article's sentences: "Text: Wikipedia · CC BY-SA 4.0". The article itself
 * is the head's *Wikipedia* link, one line below, so it is not linked twice.
 */
function LeadCreditLine() {
  return (
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
      {'Text: Wikipedia · '}
      <Link href={WIKIPEDIA_TEXT_LICENCE} target="_blank" rel="noopener noreferrer" color="inherit" underline="hover">CC BY-SA 4.0</Link>
    </Typography>
  );
}

/** The Curate button, set as a link of the row it stands in. */
function QuietButton({ children }: { children: ReactNode }) {
  return (
    <Box component="span" sx={{ '& .MuiButton-root': { fontSize: 13, fontWeight: 400, p: 0, lineHeight: 'inherit', textTransform: 'none', verticalAlign: 'baseline' } }}>
      {children}
    </Box>
  );
}

export function CardHead({ item, kinds = [item] }: {
  item: ReviewQueueItem;
  /** Every membership the card asks about, the item's own when omitted (#1264). */
  kinds?: readonly KindOfCard[];
}) {
  // The first two sentences of the place's English article (#2185, #2187): the line of what
  // the place is, in its article's words. Without them the source's description.
  const lead = useArticleLead(item);
  const [showMap, setShowMap] = useState(false);
  // Keyed by the place: a click on one card's "+49 regions" must not unfold the next card's.
  const [regionsShownFor, setRegionsShownFor] = useState<number | null>(null);
  const image = extractImageUrl(item.image_url ?? null);
  // A place made of several has no coordinate of its own (ADR-0095): the stored point is
  // only the anchor of one of its places, so the map is not offered for it.
  const hasPoint = typeof item.latitude === 'number' && typeof item.longitude === 'number'
    && (item.offered_locations ?? 0) <= 1;
  const regions = regionsInOrder(item.region_names ?? [], item.top_region_names ?? []);
  const topRegions = item.top_region_names ?? [];
  const regionsFolded = regions.length > REGIONS_READ_WHOLE && topRegions.length > 0
    && topRegions.length < regions.length && regionsShownFor !== item.id;
  // Decided where they meet the DOM: a sync writes these through no request schema,
  // so the write-path rule does not hold every stored row. A refused value is not linked.
  // The article the lead was read from where one was, else the one the place names; none once the place names none.
  const wikipediaHref = safeHref(item.wikipedia_url ? lead?.url ?? item.wikipedia_url : null);
  const unescoHref = safeHref(item.unesco_url);
  // The list's table of a serial site's parts (#2183): its page names no component.
  const partsHref = safeHref((item.parts_total ?? 0) > 0
    ? worldHeritagePartsHref(item.external_id) ?? worldHeritagePartsHref(item.unesco_url)
    : null);
  // UNESCO's page given as the official website is no official site of the place (#1851).
  const officialSiteHref = safeHref(item.website_url && !isWorldHeritageCentreUrl(item.website_url) ? item.website_url : null);
  const madeOf = madeOfLabel(item.offered_locations, item.counted_works_total ?? undefined);
  const description = lead ? [lead.sentence, lead.next].filter(Boolean).join(' ') : (item.object_description?.trim() || null);
  const kindWords = [kindsLine(kinds), madeOf].filter(Boolean).join(' · ');

  return (
    <Box sx={{ containerType: 'inline-size', mb: 2 }}>
      <Box sx={{ display: 'flex', gap: 1.75, alignItems: 'flex-start', [STACKED]: { flexDirection: 'column', gap: 1.25 } }}>
        <DenseThumbnail
          imageUrl={item.image_url}
          title={item.name}
          credit={item.image_credit}
          width={96}
          height={72}
          thumbnailWidth={330}
          frameSx={{ [STACKED]: { width: '100%', height: 160 } }}
        />
        <Box sx={{ minWidth: 0, flex: 1, width: '100%' }}>
          <Typography component="h2" sx={{ fontSize: 18, fontWeight: 600, lineHeight: 1.3 }}><PlaceTitle name={item.name} /></Typography>
          {description && (
            // What the place is, in one line, whole on hover (#1780): a UNESCO paragraph
            // must not push the card's table down.
            <Typography noWrap title={description} sx={{ fontSize: 15, color: 'text.secondary', lineHeight: 1.45 }}>
              {description}
            </Typography>
          )}
          {/* A text taken from elsewhere carries its credit wherever it is shown: UNESCO's (ADR-0149), Wikipedia's (#2187). */}
          {lead && <LeadCreditLine />}
          {!lead && description && (
            <DescriptionCreditLine source={item.object_description_source} adapted={item.object_description_adapted} />
          )}
          {/* Wikidata's line is its editors' word on the item, not the catalogue's (#2187): "river in Turkey" under Aegospotami. */}
          {!lead && description && item.object_description_wikidata && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Wikidata's description</Typography>
          )}
          {kindWords && <Typography sx={{ ...QUIET, mt: 0.25 }}>{kindWords}</Typography>}
          {/* Where else the catalogue has the place, and how it stands there (#2187). */}
          <OtherKindsLine placeId={item.id} name={item.name} askedKindIds={kinds.map(kind => kind.kind_id)} />
          {/* What the picture is, where it is no photograph (#2192): Banqiao Dam's is a map. */}
          {image && <PictureClassMark experienceId={item.id} url={image} />}
          {item.part_of && <PartOfLine partOf={item.part_of} />}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.75, rowGap: 0.25, mt: 0.5, fontSize: 13, alignItems: 'baseline' }}>
            <Entry><SourceId id={item.external_id} kind={item.kind_name} sourcePage={item.unesco_url ?? item.website_url} named /></Entry>
            {wikipediaHref && (
              <Entry>
                {/* The article the card's first line is read from, where it read one (#2185). */}
                {/* Named by its language where it is not English (#1964). */}
                <OutLink href={wikipediaHref}>{wikipediaWords(null, wikipediaHref)}</OutLink>
                {/* The stored article stays the reference; the reader's edition is offered beside it (#2209). */}
                <ReaderEditionBeside article={item.wikipedia_url} />
              </Entry>
            )}
            {officialSiteHref && officialSiteHref !== unescoHref && item.website_url && (
              <Entry>
                {/* With whether it still answers (#2165), keyed by the address as the catalogue holds it. */}
                <CheckedWebsite experienceId={item.id} url={item.website_url} short>
                  <OutLink href={officialSiteHref}>Official site</OutLink>
                </CheckedWebsite>
              </Entry>
            )}
            {unescoHref && <Entry><OutLink href={unescoHref}>UNESCO page</OutLink></Entry>}
            {partsHref && <Entry><OutLink href={partsHref}>List of its parts</OutLink></Entry>}
            {hasPoint && (
              // Opens a map here rather than navigating: no address positions the map,
              // so a link would drop the curator out of the queue mid-decision.
              <Entry>
                <Link component="button" type="button" underline="hover" onClick={() => setShowMap(true)} sx={{ fontSize: 13 }}>
                  On the map
                </Link>
              </Entry>
            )}
            {/* The place itself, in its curation dialog (#2293). */}
            <Entry><QuietButton><CuratePlaceButton placeId={item.id} /></QuietButton></Entry>
          </Box>
          {regions.length > 0 && (
            // Where the place counts, and so what a refusal takes it out of and why the card
            // reached a region-scoped curator. A long list folds to its broadest (#2195).
            <Typography component="div" sx={{ ...QUIET, mt: 0.5 }}>
              Counts in {(regionsFolded ? regions.filter(name => topRegions.includes(name)) : regions).join(', ')}
              {regionsFolded && (
                <>
                  {' '}
                  <Link component="button" type="button" underline="hover" onClick={() => setRegionsShownFor(item.id)}
                    sx={{ fontSize: 13, verticalAlign: 'baseline' }}>
                    +{plural(regions.length - topRegions.length, 'region')}
                  </Link>
                </>
              )}
            </Typography>
          )}
        </Box>
      </Box>

      {hasPoint && (
        <PointPreviewDialog
          open={showMap}
          onClose={() => setShowMap(false)}
          name={item.name}
          latitude={item.latitude as number}
          longitude={item.longitude as number}
          // Where the card's own question is a different coordinate, the map shows that move.
          movedTo={proposedPoint(item.proposed)}
          placesOf={[item.id]}
        />
      )}
    </Box>
  );
}
