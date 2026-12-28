/**
 * The places in view that a region's list ends before (#3658).
 *
 * A list holds at most `WHOLE_REGION_LIMIT` places, the best known of each kind,
 * and from afar that is all a continent's map can show. Zoomed into Moldova the
 * rest would be missed: the churches Europe's list leaves out are what stands
 * there. So once the map draws pins, the rows of what it shows are read, and
 * the caller puts them into the list beside the ones it holds.
 *
 * Asked as the grounds are (`groundsView.ts`): the view snapped outward, and
 * again only when no answer held has what the map shows, so a short pan and a
 * zoom inwards ask nothing.
 *
 * The rows of the last few views stay when the map goes on. Somebody reading
 * the places of Moldova keeps them when the map moves to Estonia or out to the
 * whole continent (`useListInView`), and a map brought back asks nothing.
 */

import { useCallback, useMemo, useState } from 'react';
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import { CARDS_WITH_LIST, WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { fetchExperiencesByRegion, type Experience } from '../api/experiences';
import { queryKeys } from '../api/queryKeys';
import { boxCovers } from '../components/experienceMarkers/groundsView';
import { boxForViewport, detailForZoom } from '../components/experienceMarkers/worldPointsView';
import type { PointsBox } from '../api/worldPoints';
import type { MapView } from '../utils/viewBounds';

type Answer = Awaited<ReturnType<typeof fetchExperiencesByRegion>>;

/** How many views' rows are held: a write that refetches the list refetches each of them. */
const VIEWS_HELD = 6;

const isSameBox = (a: PointsBox, b: PointsBox) => a.west === b.west && a.south === b.south && a.east === b.east && a.north === b.north;
const isCut = (answer: Answer) => answer.total > answer.experiences.length;

interface ReadView { box: PointsBox; cut: boolean }
const NO_VIEWS: readonly ReadView[] = [];
const NONE: { rows: readonly Experience[]; portraits: Answer['portraits'] | undefined } = { rows: [], portraits: undefined };

/** Every view's rows, each place once, and the portraits of the people they name. */
function together(answers: readonly (Answer | undefined)[]): typeof NONE {
  const read = answers.filter(answer => answer !== undefined);
  if (read.length === 0) return NONE;
  const rows = new Map(read.flatMap(answer => answer.experiences).map(place => [place.id, place]));
  return { rows: [...rows.values()], portraits: Object.assign({}, ...read.map(answer => answer.portraits)) };
}

/** `rows` holds the places of the views read, `whole` says that none of the view on screen is missing. */
export function useRowsInView({ regionId, view, asked }: {
  regionId: number | null;
  view: MapView | null;
  /** Whether the region's list is cut, today's: a past year's is read whole or not at all. */
  asked: boolean;
}): typeof NONE & { whole: boolean } {
  const [read, setRead] = useState<{ regionId: number | null; views: readonly ReadView[] }>({ regionId: null, views: NO_VIEWS });
  const views = asked && read.regionId === regionId ? read.views : NO_VIEWS;
  const box = useMemo(() => {
    if (!asked || regionId === null || view === null || detailForZoom(view.zoom) !== 'markers') return null;
    // An answer that was itself cut is asked again for a smaller view: it holds fewer places.
    return views.find(held => !held.cut && boxCovers(held.box, view))?.box ?? boxForViewport(view);
  }, [asked, regionId, view, views]);
  const boxes = useMemo(() => {
    const held = views.map(({ box: heldBox }) => heldBox);
    return box === null || held.some(heldBox => isSameBox(heldBox, box)) ? held : [...held, box];
  }, [box, views]);

  const combine = useCallback((results: UseQueryResult<Answer>[]) => results.map(({ data }) => data), []);
  const answers = useQueries({
    queries: boxes.map(asking => ({
      queryKey: queryKeys.experiences.byRegionInView(regionId, asking),
      queryFn: () => fetchExperiencesByRegion(regionId!, { includeChildren: false, limit: WHOLE_REGION_LIMIT, box: asking, cards: CARDS_WITH_LIST }),
      staleTime: 300_000,
    })),
    combine,
  });
  const current = box === null ? undefined : answers[boxes.findIndex(asking => isSameBox(asking, box))];
  if (box !== null && current !== undefined && views.find(held => isSameBox(held.box, box))?.cut !== isCut(current)) {
    setRead({ regionId, views: [...views.filter(held => !isSameBox(held.box, box)), { box, cut: isCut(current) }].slice(-VIEWS_HELD) });
  }
  const rows = useMemo(() => together(answers), [answers]);
  return { ...rows, whole: current !== undefined && !isCut(current) };
}
