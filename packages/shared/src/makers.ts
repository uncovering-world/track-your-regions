/**
 * Who made a place, and in what role (#2651, ADR-0225 decisions 7 and 11):
 * the rows of `experience_makers` (`db/init/07-makers.sql`), the card's makers
 * list, the curator's Makers field and a review card's words, read alike on
 * both sides (ADR-0065).
 *
 * A maker has a name, the Wikidata item that name was read from where it was
 * read from one, and one role. Two roles are read from Wikidata: *creator*
 * (`P170`, "Made by") and *architect* (`P84`). A creator statement whose own
 * role qualifier names an architect or a bell founder is filed under that role
 * (`ROLE_QUALIFIER_ITEMS`). The two other roles, *engineer* and *cast by*, are
 * a curator's: Wikidata lists Gustave Eiffel among the Statue of Liberty's
 * creators with no role, and Fonderie Hébrard among The Thinker's, and only a
 * curator says that Eiffel worked out its frame and that the foundry poured
 * one copy of Rodin's work.
 *
 * A place's list travels as one value (`Maker[]`), in its order: what a run
 * proposes, what a held change files and what a curator sends, under the field
 * name `makers` (`MAKERS_FIELD`).
 */

/** The roles a maker can hold, in the order a list and a menu name them. */
export const MAKER_ROLES = ['creator', 'architect', 'engineer', 'cast_by'] as const;

export type MakerRole = (typeof MAKER_ROLES)[number];

/** What a reader and a curator are told of a role: its name, its name for several makers, and one line on what it means. */
export interface MakerRoleWords {
  name: string;
  plural: string;
  hint: string;
  /** The hint for several makers of the role, as the card shows it beside the plural. */
  pluralHint: string;
}

/**
 * Each role's words, in simple English. The card shows the hint on hover and
 * on focus over the role's name, and the curator's role menu shows it under
 * each option, so both say the same thing.
 */
export const MAKER_ROLE_WORDS: Readonly<Record<MakerRole, MakerRoleWords>> = {
  creator: {
    name: 'Made by',
    plural: 'Made by',
    hint: 'The artist who created the work.',
    pluralHint: 'The artists who created the work.',
  },
  architect: {
    name: 'Architect',
    plural: 'Architects',
    hint: 'The person who designed the building or the structure.',
    pluralHint: 'The people who designed the building or the structure.',
  },
  engineer: {
    name: 'Engineer',
    plural: 'Engineers',
    hint: 'The person who worked out how it stands up: its frame and its metal.',
    pluralHint: 'The people who worked out how it stands up: its frame and its metal.',
  },
  cast_by: {
    name: 'Cast by',
    plural: 'Cast by',
    hint: 'The foundry that poured the metal for this copy. It did not design the work.',
    pluralHint: 'The foundries that poured the metal for this copy. They did not design the work.',
  },
};

/**
 * The role a creator statement (`P170`) carries in its own qualifier
 * (*object of statement has role*, `P3831`, or *subject has role*, `P2868`),
 * where it names one of the roles above. Measured on the local Wikidata subset
 * on 2026-12-01 over the creators of the seven place kinds: 33 such
 * qualifiers, of which architect (Q42973) and bell founder (Q474306) are the
 * only ones naming a role here; none names an engineer or a foundry. Any other
 * value leaves the maker a creator.
 */
export const ROLE_QUALIFIER_ITEMS: Readonly<Record<string, MakerRole>> = {
  Q42973: 'architect',
  Q474306: 'cast_by',
};

/** The qualifiers of a creator statement that may name its role. */
export const ROLE_QUALIFIER_PROPERTIES = ['P3831', 'P2868'] as const;

/**
 * The qualifiers of a creator or an architect statement that say how sure it is
 * (ADR-0320): *nature of statement* and *sourcing circumstances*.
 */
export const ATTRIBUTION_QUALIFIER_PROPERTIES = ['P5102', 'P1480'] as const;

/** Values that name a maker in doubt: the Prado's Colossus is Goya's by attribution. */
const IN_DOUBT: ReadonlySet<string> = new Set([
  'Q230768', // attribution
  'Q18122778', // presumably
  'Q30230067', // possibly
  'Q56644435', // probably
  'Q18912752', // disputed
  'Q32188232', // allegedly
  'Q13649246', // uncertainty
  'Q104378399', // dubious
  'Q18603603', // hypothetically
  'Q41719', // hypothesis
  'Q59783740', // according to some sources
  'Q34302', // doubt
  'Q408386', // inference
  'Q319141', // conjecture
  'Q73290844', // speculation
  'Q2496920', // uncertain knowledge
  'Q107217620', // unsubstantiated
]);

/** Values that take the maker back: the statement names nobody. */
const TAKEN_BACK: ReadonlySet<string> = new Set([
  'Q70918737', // former attribution
  'Q105675146', // misattribution
  'Q59237924', // debunked
  'Q16886573', // implausibility
]);

/** How a statement names its maker: for certain, by attribution, or not at all. */
export type MakerStanding = 'certain' | 'attributed' | 'none';

/**
 * How a statement names its maker, by the values of its
 * `ATTRIBUTION_QUALIFIER_PROPERTIES`. Any other value (*circa*, *mainly*,
 * *forgery*) says nothing about who the maker is, and leaves them certain.
 */
export function makerStanding(values: readonly string[]): MakerStanding {
  if (values.some((value) => TAKEN_BACK.has(value))) return 'none';
  return values.some((value) => IN_DOUBT.has(value)) ? 'attributed' : 'certain';
}

/** The field a run's change record and a curator's claim name a place's makers by. */
export const MAKERS_FIELD = 'makers';

/** The most makers a list holds; Wikidata's longest list on a catalogue place is twenty architects. */
export const MAX_MAKERS = 50;

/** The longest maker's name, Wikidata's label limit. */
export const MAX_MAKER_NAME_LENGTH = 250;

/**
 * One maker of a place: the name shown, the item it was read from (absent for
 * a name typed by a curator), the role, and the English Wikipedia article of
 * that item where it has one (#2712), which the card links the name to.
 * `attributed` marks a maker held by attribution alone (ADR-0320); absent, they
 * are certain.
 */
export interface Maker {
  item?: string;
  label: string;
  role: MakerRole;
  article?: string;
  attributed?: true;
}

const ITEM = /^Q[1-9]\d*$/;

/** The longest article address a maker holds, its column's width. */
export const MAX_MAKER_ARTICLE_LENGTH = 1000;

/** An English Wikipedia article's address, as the column's CHECK holds it: `https://en.wikipedia.org/wiki/Gian_Lorenzo_Bernini`. */
const ARTICLE = /^https:\/\/en\.wikipedia\.org\/wiki\/.+/;

/** Whether `value` is an English Wikipedia article a maker may hold. */
export const isMakerArticle = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_MAKER_ARTICLE_LENGTH && ARTICLE.test(value);

export const isMakerRole = (value: unknown): value is MakerRole =>
  typeof value === 'string' && (MAKER_ROLES as readonly string[]).includes(value);

/** One maker read off a stored or proposed value, or null where it is not one. */
function makerOf(value: unknown): Maker | null {
  if (typeof value !== 'object' || value === null) return null;
  const { item, label, role, article, attributed } = value as Record<string, unknown>;
  if (typeof label !== 'string' || label.trim() === '' || !isMakerRole(role)) return null;
  if (item !== undefined && item !== null && (typeof item !== 'string' || !ITEM.test(item))) return null;
  // An article belongs to the item: a name typed by hand carries none, and an address that is no article is dropped.
  const linked = typeof item === 'string' && isMakerArticle(article);
  return {
    ...(typeof item === 'string' ? { item } : {}), label: label.trim(), role,
    ...(linked ? { article } : {}), ...(attributed === true ? { attributed } : {}),
  };
}

/**
 * A list of makers read off a value a change record or a stored view holds,
 * dropping what is not a maker; null where the value is no list at all.
 */
export function makersOf(value: unknown): Maker[] | null {
  if (!Array.isArray(value)) return null;
  return value.map(makerOf).filter((maker): maker is Maker => maker !== null);
}

/**
 * The list grouped by role for a card, in the roles' order, each group's
 * names in the list's order: "Architects: Jean Chalgrin, Louis-Robert Goust".
 */
export function makersByRole<M extends { role: MakerRole }>(makers: readonly M[]): Array<{ role: MakerRole; makers: M[] }> {
  return MAKER_ROLES.map((role) => ({ role, makers: makers.filter((maker) => maker.role === role) }))
    .filter((group) => group.makers.length > 0);
}
