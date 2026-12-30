/**
 * One part of a serial object, on a card of its own (#1271).
 *
 * The object's card lists its parts — Prehistoric Pile Dwellings around the
 * Alps has 111, Rock Art of the Mediterranean Basin on the Iberian Peninsula
 * 758 — and a part used to be a row and a pin and nothing more. This card takes
 * the object's place in the same panel when a part is opened from its row or its
 * pin, and the address names it (`…/e/<object>/p/<part>`, `docs/tech/addresses.md`).
 *
 * It shows what a part can say for itself: its own picture with its credit, or
 * the object's, said to be the whole site's (`pointPicture`); its name and its
 * component reference, with the full name to copy; its description as Wikidata
 * gives it, shown as it is (the product decision on #1271); links to its
 * Wikidata item, to its own article where a run stored one (#1963), named by
 * its language where it is not English (#1964), and to the object's own page;
 * when it joined the World Heritage List (#3560); its dates, "Built in 1954."; and whether the visitor has
 * been there. The way back is to the object, and
 * the steps go through the object's parts in the source's order.
 *
 * The part is read from the object's own pins (`fetchExperienceLocations`),
 * keyed by the part's place (ADR-0232 decision 3), the read the card's list of
 * places already caches: it carries the description and the Wikidata item,
 * which the region feed leaves out. A part that read does not hold — withdrawn,
 * hidden, or another object's — is said so once the read has answered, and the
 * caller drops it from the address.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Box, Button, Checkbox, FormControlLabel, IconButton, Link, Stack, Typography } from '@mui/material';
import ArrowBack from '@mui/icons-material/ArrowBack';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import { useQuery } from '@tanstack/react-query';
import { fetchExperienceLocations, type ImageCredit } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import { experienceDetailsQuery } from '../../api/experienceCardQueries';
import { locationLabel, pointFullName } from '../../utils/locationLabel';
import { pictureOfObjectWords, pointPicture } from '../../utils/pointPicture';
import { wikidataItemUrl, wikipediaWords } from '../../utils/wikidataLinks';
import { useReadingLanguages } from '../../hooks/useReadingLanguages';
import { safeHref } from '../../utils/safeHref';
import { readerWebsite, websiteWords } from '../../utils/websites';
import { CopyNameButton } from './CopyButton';
import { DatesLine } from './DatesLine';
import { InscribedLine } from './InscribedLine';
import { OpenInMapsLink } from './OpenInMapsLink';
import { LazyTripsSection, LazyVisitDateLine } from './lazyVisitTrips';
import { pinRowKey } from './visitRemovals';
import { castOfWords } from './visitWords';
import { ApproximateLocationNote } from './ApproximateLocationNote';
import { ImageCreditLine } from './ImageCreditLine';
import { extractImageUrl, toThumbnailUrl } from '../../utils/imageUrl';
import { isWorldHeritageCentreUrl } from '@tyr/shared/links';
import { useReaderEdition } from './WikipediaArticleLink';
import { PlaceSidesOnCard } from './PlaceSidesOnCard';

interface WholeLineProps {
  name: string;
  /** How many of its parts a visitor sees. */
  places: number;
  /** How many casts are known, those among a museum's works too (ADR-0355); null where the whole is no work cast more than once. */
  casts: number | null;
  onOpen: () => void;
}

/** What the part belongs to: "Part of <the site> · 111 places", and for a cast "One of 5 casts of <the work>". */
function WholeLine({ name, places, casts, onOpen }: WholeLineProps) {
  return (
    <Typography variant="body2">
      {casts === null ? 'Part of' : castOfWords(casts)}{' '}
      <Link component="button" variant="body2" onClick={onOpen} sx={{ verticalAlign: 'baseline' }}>
        {name}
      </Link>
      {casts === null && places > 1 ? ` · ${places} places` : ''}
    </Typography>
  );
}

/** The object the part belongs to, as the surface that opened the card knows it. */
interface PointCardObject {
  id: number;
  name: string;
  image_url?: string | null;
  image_credit?: ImageCredit | null;
}

export interface PointCardProps {
  object: PointCardObject;
  pointId: number;
  /** Back to the object's card. */
  onBack: () => void;
  /** Open another part of the same object: a step. */
  onOpenPoint: (pointId: number, name: string) => void;
  /**
   * The parts the steps go through, where the caller's view narrows them — the
   * object's parts in the region the map is showing — and the name of that
   * view ("in Aargau"). Absent, or not holding this part, the steps go
   * through every part a visitor sees.
   */
  steps?: { ids: readonly number[]; within: string } | null;
  /** The caller does not know yet which parts the steps go through, so there is no step to take. */
  stepsPending?: boolean;
  /** The part's name takes the focus once it is drawn. A step leaves the focus on its button. */
  takesFocus?: boolean;
  /** Said once the object's points have answered without this part, so the caller drops it from the address. */
  onPointGone: () => void;
  /** Whether the visitor has been there, and the way to say so; absent for a visitor who is not signed in. */
  visited?: {
    isVisited: boolean;
    onToggle: () => void;
    /** A visit write of the traveller is on its way: the checkbox waits for it (#2120). */
    disabled?: boolean;
  } | null;
  /** The world view on screen, where a visited part on two of its regions asks which side (#2892); undefined where it holds no visits. */
  sidesIn?: number;
  /** A curator's way into correcting the part, by its label; absent for everybody else. */
  curate?: (label: string) => ReactNode;
}

export function PointCard({
  object, pointId, onBack, onOpenPoint, onPointGone, visited, steps, stepsPending = false, takesFocus = false, sidesIn, curate,
}: PointCardProps) {
  // Held as *which* picture failed, so a step to the next part tries its own.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  // The object's pages, off the read the object's card already makes and
  // caches: a World Heritage site's page at UNESCO, and the site's own website
  // where a source gave one (#1538).
  const { data: details } = useQuery(experienceDetailsQuery(object.id));
  const unescoUrl = typeof details?.metadata?.unescoUrl === 'string' ? details.metadata.unescoUrl : null;
  const officialUrl = typeof details?.metadata?.website === 'string' ? details.metadata.website : null;
  const points = useQuery({
    queryKey: queryKeys.experience.locations(object.id),
    queryFn: () => fetchExperienceLocations(object.id),
  });
  // The parts a visitor sees, in the source's order: the read serves a curator
  // the unread ones too, and a step must not land on a part nobody else sees.
  const parts = useMemo(
    () => (points.data?.locations ?? []).filter(loc => !loc.unread),
    [points.data],
  );
  // The part itself may be one the read served only to a curator — unread under
  // a gated source — and it opens for them, marked as such; the steps stay on
  // the parts a visitor sees.
  const point = (points.data?.locations ?? []).find(loc => loc.id === pointId) ?? null;
  // The same article in the reader's first language ahead of English, where its item has one (#2209);
  // asked before the card's early return, as every hook is.
  const edition = useReaderEdition(point?.wikipedia_url);
  const { order } = useReadingLanguages();
  const unread = point?.unread === true;
  // A step stays in what the caller is showing: from Riesi in Aargau, the next
  // part is Aargau's other one, not Port on Lake Geneva while the map stays put.
  const narrowed = steps && steps.ids.includes(pointId)
    ? parts.filter(loc => steps.ids.includes(loc.id))
    : null;
  const route = narrowed ?? parts;
  const at = route.findIndex(loc => loc.id === pointId);

  useEffect(() => {
    if (points.isSuccess && point === null) onPointGone();
  }, [points.isSuccess, point, onPointGone]);

  const titleRef = useRef<HTMLHeadingElement>(null);
  const isDrawn = point !== null;
  useEffect(() => {
    if (takesFocus && isDrawn) titleRef.current?.focus({ preventScroll: true });
  }, [takesFocus, isDrawn]);

  if (!point) {
    return (
      <Box sx={{ p: 2 }}>
        <Button size="small" startIcon={<ArrowBack />} onClick={onBack} sx={{ textTransform: 'none' }}>
          {object.name}
        </Button>
        {points.isError && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            This place could not be read. Try again in a moment.
          </Typography>
        )}
      </Box>
    );
  }

  const label = locationLabel(point);
  const picture = pointPicture(object, point);
  const pictureSrc = picture.imageUrl ? toThumbnailUrl(extractImageUrl(picture.imageUrl) ?? '', 500) : '';
  const step = (offset: number) => {
    const next = route[at + offset];
    if (next) onOpenPoint(next.id, locationLabel(next));
  };
  // Every one through safeHref, the two built from a QID as much as the stored
  // page: the rule is declared once, and `urlSafety.test.ts` reads every href in
  // a module that carries a stored link as going through it.
  const wikidata = safeHref(wikidataItemUrl(point.wikidata_item));
  // The part's own article as a run stored it (#1963), and none where none is
  // stored: an address guessed from the item lands on a "no page found" form
  // wherever the item has no English article (#1964).
  const article = safeHref(edition?.url ?? point.wikipedia_url ?? null);
  const unescoPage = safeHref(unescoUrl);
  // The part's own website, tickets and hours, before the whole site's (#3650).
  const shown = point.website ?? officialUrl;
  // At its address in the reader's language, where it has one for each (#1799).
  const addresses = point.website ? point.websites : details?.websites;
  const website = shown === null ? null : readerWebsite(shown, addresses, order);
  // Some items give UNESCO's page as their official website, under any scheme
  // or page of it: never a second link to it (`isWorldHeritageCentreUrl`, #1851).
  const official = safeHref(website && !isWorldHeritageCentreUrl(website.url) ? website.url : null);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{ px: 1, py: 0.5, borderBottom: '1px solid', borderColor: 'divider', gap: 1 }}
      >
        <Button
          size="small"
          startIcon={<ArrowBack />}
          onClick={onBack}
          sx={{ textTransform: 'none', minWidth: 0, justifyContent: 'flex-start' }}
        >
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {object.name}
          </Box>
        </Button>
        <Stack direction="row" alignItems="center" sx={{ flexShrink: 0 }}>
          <IconButton size="small" aria-label="Previous place" disabled={stepsPending || at <= 0} onClick={() => step(-1)}>
            <ChevronLeft fontSize="small" />
          </IconButton>
          <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
            {at === -1 ? `${route.length} places` : `${at + 1} of ${route.length}`}{narrowed && steps ? ` ${steps.within}` : ''}
          </Typography>
          <IconButton size="small" aria-label="Next place" disabled={stepsPending || at === -1 || at === route.length - 1} onClick={() => step(1)}>
            <ChevronRight fontSize="small" />
          </IconButton>
        </Stack>
      </Stack>

      <Box sx={{ px: 2, pb: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
        {pictureSrc && failedSrc !== pictureSrc && (
          <>
            {/* Drawn as the object's card draws its picture: a fixed height, so
                the row the list measures does not grow when the bytes arrive,
                and the credit only with a picture that is on screen. */}
            <Box
              component="img"
              // Keyed on the address: Prev and Next change the point on this
              // same card, and a reused <img> would keep the last part's
              // photograph under the next part's name until it decodes (#844).
              key={pictureSrc}
              src={pictureSrc}
              alt={label}
              onError={() => setFailedSrc(pictureSrc)}
              sx={{ width: '100%', height: 250, objectFit: 'contain', borderRadius: 1, mt: 1.5, bgcolor: 'background.shade100' }}
            />
            <ImageCreditLine credit={picture.imageCredit} surface="line" />
          </>
        )}
        {pictureSrc && failedSrc !== pictureSrc && picture.pictureOfObject && (
          <Typography variant="caption" color="text.secondary" sx={{ fontStyle: 'italic' }}>
            {pictureOfObjectWords(details?.cast_group === true, 'place')}
          </Typography>
        )}

        <Box>
          <Stack direction="row" alignItems="center" sx={{ gap: 0.5 }}>
            <Typography ref={titleRef} tabIndex={-1} variant="h6" component="h2" sx={{ fontWeight: 700, lineHeight: 1.25, outline: 'none' }}>
              {label}
            </Typography>
            <CopyNameButton fullName={pointFullName(object.name, point)} />
            {curate?.(label)}
          </Stack>
          {point.external_ref && point.external_ref !== label && (
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
              {point.external_ref}
            </Typography>
          )}
          {/* The maps link below leads to the source's point, which may be off (#1912). */}
          <ApproximateLocationNote reason={point.approximate} />
        </Box>

        {unread && (
          <Typography variant="caption" color="warning.main">
            Not published yet: only curators see this place until it is published.
          </Typography>
        )}

        <WholeLine
          name={object.name}
          places={parts.length}
          casts={details?.cast_group ? parts.length + (details.cast_museums?.length ?? 0) : null}
          onOpen={onBack}
        />
        <InscribedLine details={point} mb={0} />
        {/* Each kind has its own word in the line, so its name is not sent with a part. */}
        {point.time && (
          <DatesLine details={{ time: point.time, kinds: (point.kind_ids ?? []).map(id => ({ kind_id: id, kind_name: '' })) }} mb={0} />
        )}

        {point.description && <Typography variant="body2">{point.description}</Typography>}

        <Stack direction="row" alignItems="center" sx={{ gap: 2, flexWrap: 'wrap', '&:empty': { display: 'none' } }}>
          {article && (
            <Link href={article} target="_blank" rel="noopener noreferrer" variant="body2">{wikipediaWords(edition, point.wikipedia_url)}</Link>
          )}
          {wikidata && (
            <Link href={wikidata} target="_blank" rel="noopener noreferrer" variant="body2">
              Wikidata {point.wikidata_item}
            </Link>
          )}
          {unescoPage && (
            <Link href={unescoPage} target="_blank" rel="noopener noreferrer" variant="body2">
              UNESCO page
            </Link>
          )}
          {official && official !== unescoPage && (
            <Link href={official} target="_blank" rel="noopener noreferrer" variant="body2">
              {websiteWords(website?.language ?? null)}
            </Link>
          )}
          {/* The part's own point, to the visitor's maps app (#1194): the row it was
              opened from offered it, and the part's card does too. */}
          <OpenInMapsLink point={point} label={pointFullName(object.name, point)} />
        </Stack>

        {/* The visit is recorded on the place, as a part's row records it; whether
            the whole site counts as visited is a question of its own (#768). Not on
            an unread part: nobody can visit what no reader is shown, and the
            endpoint refuses it. */}
        {visited && !unread && (
          <FormControlLabel
            control={(
              <Checkbox
                size="small"
                checked={visited.isVisited}
                disabled={visited.disabled}
                onChange={visited.onToggle}
                sx={{ '&.Mui-checked': { color: 'success.main' } }}
              />
            )}
            label={<Typography variant="body2">I have been to {label}</Typography>}
          />
        )}
        {/* A part is a place of its own: one whose ground lies on two regions asks
            which side the traveller was on, as a place's card does (#2892). */}
        {visited && !unread && <PlaceSidesOnCard placeId={point.id} worldViewId={sidesIn} />}
        {/* The trips are the part's own place's, where the traveller was: Sanahin
            Monastery's, not the site's (#2120). */}
        {visited && !unread && <LazyVisitDateLine at={pinRowKey(pointId)} />}
        {visited && !unread && <LazyTripsSection visitOf={{ of: 'place', id: point.id }} />}
      </Box>
    </Box>
  );
}
