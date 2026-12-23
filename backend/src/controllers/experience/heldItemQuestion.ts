/**
 * The question Jev is asked about an item a component holds by its own World
 * Heritage number (#1944, ADR-0301): is the item this component? A question
 * of its own beside the candidates' (`questionFor`,
 * componentItemSuggestionController.ts), with its own version and its own
 * key: a candidate was found by a search and is judged by where it was found,
 * while this item comes with a number that speaks for it and is now and then
 * on the wrong item.
 *
 * It gives the facts as fields rather than prose, about any site in the world:
 * what the World Heritage list says of the site, the lines beside this one in
 * the list, since a number is most often a neighbour's, the components nearest
 * to the item, and the country of each side, since a namesake is often abroad.
 * The item's World Heritage references are not told: Jev would take the number
 * in question as the answer.
 *
 * Of an item it is sure is another place it is asked a second time, told every
 * name Wikidata has for it, up to forty (`everyName`, ADR-0305): the local subset
 * keeps labels in eight languages and no aliases, and an alias is now and then
 * the component's own name. The Iwami Silver Mine Museum stands in the
 * magistrate's office that line 1246bis-001b names, and only its Japanese
 * alias says so.
 */

import { createHash } from 'node:crypto';
import type { JevChoiceAsked } from '../../services/jev/jevClient.js';
import type { HeldItem } from '../../services/sync/heldItems.js';
import type { Judgement } from './componentItemSuggestions.js';

/**
 * The version of the question below. A change of its words, its options or the
 * facts it is told is a new question, so it moves with them, and no answer to
 * the old one stands for the new one.
 */
export const HELD_ITEM_QUESTION_VERSION = 1;

/** The version of the held item's question `SURE_READING` was measured on (ADR-0301). */
export const MEASURED_HELD_QUESTION = 1;

const QUESTION = "A Wikidata item carries this component's World Heritage number. Such numbers are now and then written on the wrong item, usually on a neighbouring line of the same list or on a namesake. "
  + 'Compare `component` with `item`, reading the names in whatever language and spelling they stand, and what `site` says of its components. Is the item this component?';

const CRITERIA: Record<Judgement, string> = {
  same: 'The item is this component, or the monument, reserve, town or work this component is known as, under any name or spelling, even where its coordinate is some way off, or it is drawn a little wider or narrower than the component',
  part_of: 'The item is one part inside this component',
  contains: 'The item is something wider that this component is a part of',
  other: 'The item is a different thing: another component of the site, a neighbour, or a namesake somewhere else, as one in another country far from the component is, so its picture and article would show a traveller the wrong place',
  unsure: 'The facts do not decide it',
};

/** How much of what the World Heritage list says of the site Jev is told. */
const SITE_TEXT_CHARS = 1500;
/** How many names of the item Jev is told, the one it is called by among them. */
const NAMES_MAX = 8;
/** How many it is told the second time. */
const EVERY_NAME_MAX = 40;
/** A name that is an inventory's code and tells nothing of the thing: `EC-PTA-02/CS-2011` of the Inca road. */
const CODE = /^(?=.*\d)[\p{Lu}\d\s./-]+$/u;

/** The list's text without its markup, cut. */
function plain(text: string | null): string | undefined {
  return text ? text.replace(/<[^<>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SITE_TEXT_CHARS) : undefined;
}

const some = <T>(values: readonly T[] | undefined): readonly T[] | undefined => (values?.length ? values : undefined);

function distance(metres: number): string {
  const km = metres / 1000;
  if (km < 1) return `${Math.round(metres)} m`;
  return `${km.toFixed(km < 10 ? 1 : 0)} km`;
}

/** The site the component is in, as the context of every question about one of its components. */
export function heldItemSite({ site }: Pick<HeldItem, 'site'>): Record<string, unknown> {
  return {
    site: {
      name: site.name, countries: site.countries, what_the_world_heritage_list_says: plain(site.description),
      number_of_components: site.components,
    },
  };
}

/** How the item is called, by the labels the subset holds, or by `everyName` it has. */
function called(held: HeldItem, everyName?: readonly string[]): Record<string, unknown> {
  const names = everyName ?? held.names.slice(0, NAMES_MAX);
  const name = held.label ?? names[0];
  if (everyName && name && [name, ...names].every(one => CODE.test(one))) {
    return { name: 'none: Wikidata gives it only an inventory code', inventory_code: name };
  }
  const others = names.filter(one => one !== held.label);
  return { name: name ?? 'no label', other_names: some(everyName ? others.slice(0, EVERY_NAME_MAX) : others) };
}

/** The component and the item, as the question compares them; a fact nobody states is left out. */
function facts(held: HeldItem, everyName?: readonly string[]): { component: Record<string, unknown>; item: Record<string, unknown> } {
  const { evidence } = held;
  return {
    component: {
      name: held.name, country: some(held.countries), neighbouring_lines_of_the_list: some(held.neighbours),
    },
    item: {
      ...called(held, everyName),
      description: evidence.description ?? undefined, country: some(held.itemCountries),
      instance_of: some(evidence.kinds), part_of: some(evidence.partOf), located_in: some(evidence.locatedIn),
      heritage_designations: some(evidence.designations),
      distance_from_component: held.metres === null ? 'the item states no coordinate' : distance(held.metres),
      other_components_nearest_to_the_item: some(held.nearest.map(one => `${one.name} (${distance(one.metres)})`)),
    },
  };
}

/** The question about one item, over the context `heldItemSite` gives; told `everyName` it has, the second one. */
export function heldItemQuestion(held: HeldItem, everyName?: readonly string[]): JevChoiceAsked {
  return { instructions: { question: QUESTION, ...facts(held, everyName) }, criteria: CRITERIA };
}

/**
 * What an answer is kept under: the question's version and everything it was
 * told, the site by a digest since its text is long and every component's the
 * same. An answer stands while all of it does, so a part nothing changed about
 * is not asked again.
 */
export function heldItemAsked(held: HeldItem): Record<string, unknown> {
  return {
    heldQuestion: HELD_ITEM_QUESTION_VERSION, whole: held.siteId,
    site: createHash('sha256').update(JSON.stringify(heldItemSite(held))).digest('hex').slice(0, 16),
    ...facts(held),
  };
}

/** What the second question refers to the first by, and what its answer is found by. */
export function firstAsked(held: HeldItem): string {
  return createHash('sha256').update(JSON.stringify(heldItemAsked(held))).digest('hex').slice(0, 16);
}

/** What the second answer is kept under: the first question, which it stands and falls with, and the names it was told. */
export function confirmingAsked(held: HeldItem, everyName: readonly string[]): Record<string, unknown> {
  return { confirms: firstAsked(held), item: called(held, everyName) };
}
