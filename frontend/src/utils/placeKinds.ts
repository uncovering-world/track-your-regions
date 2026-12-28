/**
 * A place in one of its kinds (ADR-0084, #1245).
 *
 * A place belongs to no kind; each row carries every kind it is offered in
 * (`kinds`), none of them the primary one. A surface that shows one kind — a
 * Discover list of Archaeology, say — shows the place as that kind sees it: in
 * that kind's colour and with that kind's type, since the Capitoline Museums
 * are a museum in Archaeology and have no type in Art Museums. A kind may call
 * the place by a name of its own too (`nameInKind`).
 */

import { foldLabel } from '@tyr/shared/labels';
import { lifePlaceName, type LifeAct } from '@tyr/shared/commemorates';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import { hasExtent } from './experienceTypes';

interface PlaceKind {
  kind_id: number;
  kind_name: string;
  kind_priority: number;
  type: string | null;
  /** The kind's own listing (#1289); absent on a row cached from an answer older than the field. */
  source_membership?: 'present' | 'former';
  /** What the kind calls the place, where that is not its own name (`nameInKind`). */
  place_name?: string;
}

interface WithKinds {
  kind_id: number;
  kind_name: string;
  kind_priority: number;
  type: string | null;
  kinds: PlaceKind[];
}

/**
 * The kind a card is opened under when the address names none: the row's own
 * kind where the place is offered in it, otherwise the first it is offered in,
 * and null where it is offered in none. Read off `kinds`, as the kind filter is,
 * so the kind written into the address is one whose list holds the card.
 */
export function kindToOpenIn(row: Pick<WithKinds, 'kind_id' | 'kinds'>): number | null {
  const kinds = row.kinds ?? [];
  if (kinds.some(entry => entry.kind_id === row.kind_id)) return row.kind_id;
  return kinds[0]?.kind_id ?? null;
}

/**
 * The row as `kindId` shows it, or null where the place is not offered in that
 * kind. The row's own kind fields are replaced by that kind's, so everything
 * that reads them — the colour, the type chip, the group — reads the kind the
 * reader is looking at. A kind that no longer lists the place shows it in that
 * kind's section instead (ADR-0217 decision 7), a row of its own.
 */
export function shownInKind<T extends WithKinds>(row: T, kindId: number): T | null {
  // `?? []`: a row cached from an answer older than the field carries none.
  const kind = (row.kinds ?? []).find(entry => entry.kind_id === kindId);
  if (!kind) return null;
  return {
    ...row,
    kind_id: kind.kind_id,
    kind_name: kind.kind_name,
    kind_priority: kind.kind_priority,
    type: kind.type,
  };
}

/** What a row must carry to be named by its kind. */
interface KindNamed {
  name: string;
  kind_id: number;
  kinds?: ReadonlyArray<{ kind_id: number; place_name?: string }> | null;
}

/**
 * What the row's kind calls the place: its own name, `row.name`, save that Famous
 * people's places makes afresh a name that says only what happened there, "Ada
 * Lovelace: lived here" (ADR-0331). Asked by every surface that
 * shows a place under one kind. A surface over all of a place's kinds (Map
 * mode's pins, the search) and a curator's screen read `row.name`, and a row
 * that may stand for either says so with `ownName`. The server makes the name;
 * nothing here words one, and `PlaceTitle` draws it.
 */
export function nameInKind(row: KindNamed, ownName = false): string {
  if (ownName) return row.name;
  return row.kinds?.find(kind => kind.kind_id === row.kind_id)?.place_name ?? row.name;
}

/** A row that may name the people whose lives its place was part of. */
interface NamedForLives extends KindNamed {
  marked_lives?: ReadonlyArray<{ label: string; acts?: LifeAct[]; near?: boolean }>;
}

/**
 * Whether the name the row shows holds what a reader typed, both sides folded,
 * so a search finds what the screen shows whatever the row holds (#835). In
 * Famous people's places the people are searched too: "newton" finds
 * Woolsthorpe Manor. A colon counts for nothing: "ada lovelace lived" finds
 * "Ada Lovelace: lived here". Nothing typed finds every row.
 */
export function nameHolds(row: NamedForLives, typed: string): boolean {
  const searched = (text: string) => foldLabel(text.replaceAll(':', ''));
  const people = row.kind_id === FAMOUS_PEOPLES_PLACES_KIND_ID ? lifePlaceName(row.marked_lives ?? []) : null;
  return [nameInKind(row), people ?? ''].some(text => searched(text).includes(searched(typed)));
}

/**
 * A kind's rows in the order of the names it calls them by. The answer lists
 * the places by their own names, so rows no kind renames are in order already
 * and are handed back as they came.
 */
export function inNameOrder<T extends KindNamed>(rows: T[]): T[] {
  if (rows.every(row => nameInKind(row) === row.name)) return rows;
  return [...rows].sort((a, b) => nameInKind(a).localeCompare(nameInKind(b)));
}

/**
 * The names of every kind the place is offered in, for a hover card (#1262):
 * the Capitoline Museums read "Art Museums · Archaeology". The row's own kind
 * where it carries no `kinds` — a row cached from an answer older than the
 * field, or a listed row no offered membership names (#1275).
 */
export function placeKindNames(row: Pick<WithKinds, 'kind_name'> & { kinds?: PlaceKind[] }): string | null {
  const names = row.kinds?.length ? row.kinds.map(kind => kind.kind_name) : [row.kind_name];
  return names.filter(Boolean).join(' · ') || null;
}

/**
 * Whether the place's card reads a site's finds (#894): the row's own kind
 * where the card is one kind's row, any kind of the place on its own page,
 * which stands over all of them (#1262) — the Pantheon, a site in
 * Archaeology, shows its finds there whichever kind its row is first listed in.
 */
export function placeHasExtent(
  row: Pick<WithKinds, 'kind_id' | 'type'> & { kinds?: PlaceKind[] },
  everyKind: boolean,
): boolean {
  if (everyKind && row.kinds?.length) return row.kinds.some(kind => hasExtent(kind.kind_id, kind.type));
  return hasExtent(row.kind_id, row.type);
}

/**
 * Whether the place's card reads its finds: a site's (`placeHasExtent`), or a
 * place a curator linked finds to as coming from it (#2242), which the row's
 * count of finds on view says before any read — a World Heritage row such as
 * Babylon, listed under its own kind. One rule for the card and the readiness
 * gate that waits for it, so the row's count and the card never disagree (#907).
 */
export function cardAsksFinds(
  row: Pick<WithKinds, 'kind_id' | 'type'> & { kinds?: PlaceKind[]; finds_count?: number },
  everyKind: boolean,
): boolean {
  return placeHasExtent(row, everyKind) || (row.finds_count ?? 0) > 0;
}

/** World Heritage: any of its places may be where a find came from (#2242). */
const WORLD_HERITAGE_KIND_ID = 1;

/** The place stands in World Heritage Sites, on its row or among its kinds: a site may be made of parts (#2118). */
export function standsInWorldHeritage(row: { kind_id: number; kinds?: PlaceKind[] | null }): boolean {
  return row.kind_id === WORLD_HERITAGE_KIND_ID || (row.kinds ?? []).some(kind => kind.kind_id === WORLD_HERITAGE_KIND_ID);
}

/** One kind of a place, by its id and its type within the kind. */
function mayBeOriginIn(kindId: number, type: string | null | undefined): boolean {
  return kindId === WORLD_HERITAGE_KIND_ID || hasExtent(kindId, type);
}

/**
 * Whether a run may have proposed a find as coming from this place (#2242),
 * so its curation dialog asks its curator (`SiteFindQuestions`): a World Heritage place, or an
 * Archaeology site, through any kind it is offered in. Never a museum, which
 * is where finds are shown, not where they came from — the Louvre is an
 * Archaeology museum.
 */
export function mayBeFindOrigin(row: Pick<WithKinds, 'kind_id' | 'type'> & { kinds?: PlaceKind[] }): boolean {
  if (row.kinds?.length) return row.kinds.some(kind => mayBeOriginIn(kind.kind_id, kind.type));
  return mayBeOriginIn(row.kind_id, row.type);
}

interface WithFame {
  kind_id: number;
  kinds?: ReadonlyArray<{ kind_id: number; fame?: number | null }> | null;
}

/** How well known a row is in the kind it is listed under (`knownSql`), or null where nobody has measured it yet. */
function fameIn(row: WithFame): number | null {
  return row.kinds?.find(kind => kind.kind_id === row.kind_id)?.fame ?? null;
}

/** How well known a place is, by the best of its kinds: one number over all of them. */
export const fameOf = (row: WithFame): number => Math.max(0, ...(row.kinds ?? []).map(kind => kind.fame ?? 0));

/**
 * A kind's places, the best known first (the maintainer, 2026-11-01): Rome's
 * places of worship open on St Peter's and the Pantheon, not on an abbey whose
 * name comes first. A place not measured yet follows those that are. Stable, so
 * equals keep the list's own order, by name.
 */
export function byFame(a: WithFame, b: WithFame): number {
  const fa = fameIn(a);
  const fb = fameIn(b);
  if (fa === null || fb === null) return (fa === null ? 1 : 0) - (fb === null ? 1 : 0);
  return fb - fa;
}
