/**
 * The structural maps' vocabularies (#2634): the words the schema holds for every map, whatever its
 * subject. In the repository this is packages/shared/src/maps.ts (@tyr/shared/maps); scripts/db-fields.mjs emits each
 * CHECK that holds them from here, so the schema keeps no copy written by hand (ADR-0065). A map's own words (its edge
 * kinds and how each behaves, its refusal reasons, its classes, its region labels) are its rows (map_terms), never
 * declared here: nothing in the model is named for a domain.
 */

/** How the viewer draws a map: a hint the viewer reads, which no rule of the model does. */
export const MAP_DRAWINGS = ['tree', 'timeline', 'table'] as const;
export type MapDrawing = (typeof MAP_DRAWINGS)[number];

/**
 * The axis a map's nodes are dated on: years (a period of the world's time: an epoch, a culture, a style) or the day of
 * the year (a window that comes round every year, a festival's season: ADR-0217 d9). A node's dates are of its map's
 * axis, years as EDTF or a season window, never both.
 */
export const MAP_AXES = ['years', 'day_of_year'] as const;
export type MapAxis = (typeof MAP_AXES)[number];

/** The subjects a feed reads: places, works, and class objects (a place that is a type: the khachkar, a species). */
export const FEED_SUBJECTS = ['place', 'work', 'class'] as const;
export type FeedSubject = (typeof FEED_SUBJECTS)[number];

/**
 * The feeds that are no property (a property's feed is its P-id): own_item, the subject's own item (a class object
 * whose item is the humpback whale's sits at the humpback whale), and found_at, a work's find spot, which places a work
 * for the date rule and for a bounded node.
 */
export const FEED_RULES = ['own_item', 'found_at'] as const;
export type FeedRule = (typeof FEED_RULES)[number];

/**
 * The three vocabularies of a map's terms the rules read, in this order: link (the kinds of its edges, with how each
 * behaves), refusal (the reasons of its answers) and region (the labels a curator resolves to the catalogue's
 * regions). Every other vocabulary is a free name of the map's own.
 */
export const RULE_VOCABULARIES = ['link', 'refusal', 'region'] as const;
export type RuleVocabulary = (typeof RULE_VOCABULARIES)[number];

/**
 * Why a subject sits at a node: a classification statement that lands there (value), the subject's own item (item),
 * or the date rule placing a work on a scale by its year of making (date).
 */
export const NODE_BASES = ['value', 'item', 'date'] as const;
export type NodeBasis = (typeof NODE_BASES)[number];

/**
 * A node's goal level, chosen by its map's editor and never taken from the tree's roots: 1, the coarse level every
 * traveller collects ("styles: 23 of 78"), and 2, the enthusiast's finer one, which stands under a level-1 goal. A map
 * closes level by level, each counted apart and never summed, as a region's levels are.
 */
export const GOAL_LEVELS = [1, 2] as const;
export type GoalLevel = (typeof GOAL_LEVELS)[number];

/**
 * How many leads a node passes up its tree: the first one or two of its own composed list of representatives join its
 * parent's list after the parent's own entries.
 */
export const NODE_LEADS = [1, 2] as const;
export type NodeLeads = (typeof NODE_LEADS)[number];

/** A gloss is its editor's draft until a curator has reviewed it, and a traveller reads a reviewed one only. */
export const GLOSS_STATUSES = ['draft', 'reviewed'] as const;
export type GlossStatus = (typeof GLOSS_STATUSES)[number];

/**
 * The questions a map raises, each with the answers a curator gives (questions.ask, questions.answer): map_reason,
 * whether a refusal under a reason that asks stands; map_flag, a node's row under a term that asks, kept as the
 * node's history or resolved by what the curator did in the same step.
 */
export const MAP_ASKS = {
  map_reason: ['kept'],
  map_flag: ['kept', 'resolved'],
} as const;
export type MapAsk = keyof typeof MAP_ASKS;
export type MapAnswer<A extends MapAsk> = (typeof MAP_ASKS)[A][number];
