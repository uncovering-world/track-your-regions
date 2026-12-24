/**
 * A place's makers as the place pass reads them from Wikidata (#2651): its
 * creators (`P170`) and its architects (`P84`), each with its item and label,
 * in the order they worked (`makersOfStatements`). Both doors, the live service
 * (`publicArt/queries.ts fetchEntityFacts`) and the local subset
 * (`subset/publicArt.ts subsetEntityFacts`), build the list here, so the two
 * read one rule.
 *
 * A creator statement whose own role qualifier names a role of
 * `@tyr/shared/makers` is filed under it (`ROLE_QUALIFIER_ITEMS`): a creator
 * typed an architect is an architect. Any other creator is a creator: the
 * Statue of Liberty names Bartholdi, Eiffel and Hunt as its creators, and only
 * Bartholdi's statement carries a role, sculptor.
 *
 * That is the artist of a work, a place of Public art or of Monuments &
 * memorials. Of a building or a site Wikidata names anybody who had a part in
 * it (#3376): Suzuki Shōnen painted a ceiling of Tenryū-ji, Hadrian had the
 * Temple of Venus and Roma built, the Paccard foundry cast the bells of a
 * basilica in Annecy. So a building's creator is kept only where the person's
 * trade says what they did (`buildingRole`): Libon, an architect, designed the
 * Temple of Olympian Zeus, and André Coyne, a civil engineer, the Kariba Dam.
 *
 * A statement that says its maker is an attribution marks them, and one that
 * takes the attribution back names nobody (`makerStanding`, ADR-0320).
 */

import { foldLabel } from '@tyr/shared/labels';
import { ROLE_QUALIFIER_ITEMS, makerStanding, type Maker, type MakerRole } from '@tyr/shared/makers';
import { isQid } from '../wikidataUtils.js';

/** The role of a creator statement whose role qualifiers name `roles`. */
export function creatorRoleOf(roles: readonly string[]): MakerRole {
  for (const role of roles) {
    if (Object.hasOwn(ROLE_QUALIFIER_ITEMS, role)) return ROLE_QUALIFIER_ITEMS[role];
  }
  return 'creator';
}

/** One maker as a door reads its statement, before the list is put in order. */
export interface MakerStatement {
  item: string;
  label: string | undefined | null;
  role: MakerRole;
  /** The statement's start time (`P580`) as the door spells it, where it states one. */
  start: string | undefined;
  /** The values of the statement's `ATTRIBUTION_QUALIFIER_PROPERTIES`. */
  nature: readonly string[];
}

/**
 * Add one maker to `into` where it says anything new: one maker holds a role
 * once, by its item and by its folded name, and a label that *is* an item id
 * (the label service answering for an item with no name in the languages
 * asked) names nobody. A maker named again for certain is in doubt no longer.
 */
function addMaker(into: Maker[], maker: Pick<MakerStatement, 'item' | 'label' | 'role'>, attributed: boolean): void {
  const label = maker.label?.trim();
  if (!label || isQid(label) || !isQid(maker.item)) return;
  const folded = foldLabel(label);
  const at = into.findIndex((held) => held.role === maker.role && (held.item === maker.item || foldLabel(held.label) === folded));
  if (at === -1) {
    into.push({ item: maker.item, label, role: maker.role, ...(attributed ? { attributed } : {}) });
  } else if (!attributed && into[at].attributed) {
    delete into[at].attributed;
  }
}

/**
 * A start time as one number that sorts as the calendar does, or null where
 * none is stated: the dump's `+1806-00-00T00:00:00Z` and the live service's
 * `1806-01-01T00:00:00Z` alike.
 */
function startKey(start: string | undefined): number | null {
  const match = start ? /^([+-]?)(\d+)-(\d\d)-(\d\d)/.exec(start) : null;
  if (!match) return null;
  const year = match[1] === '-' ? -Number(match[2]) : Number(match[2]);
  return (year * 100 + Number(match[3])) * 100 + Number(match[4]);
}

/**
 * The makers one item's statements name, in the order they worked: within a
 * role, a statement that states its start (`P580`) comes by that start, the
 * rest after it in the order the door read them, which is Wikidata's
 * statement order in the subset. The Arc de Triomphe's four architects
 * follow one another, Chalgrin from 1806, Goust from 1811, Huyot from 1823
 * and Blouet from 1832, and are listed so. Roles keep the order they were
 * first read in.
 */
export function makersOfStatements(statements: readonly MakerStatement[]): Maker[] {
  const roles = [...new Set(statements.map((statement) => statement.role))];
  const makers: Maker[] = [];
  for (const role of roles) {
    const ofRole = statements
      .filter((statement) => statement.role === role)
      .map((statement, read) => ({ statement, read, start: startKey(statement.start) }))
      .sort((a, b) => {
        if (a.start !== null && b.start !== null && a.start !== b.start) return a.start - b.start;
        if ((a.start === null) !== (b.start === null)) return a.start === null ? 1 : -1;
        return a.read - b.read;
      });
    for (const { statement } of ofRole) {
      const standing = makerStanding(statement.nature);
      if (standing !== 'none') addMaker(makers, statement, standing === 'attributed');
    }
  }
  return makers;
}

const ARCHITECT = 'Q42973';
const CIVIL_ENGINEER = 'Q13582652';
/** Painter and sculptor: who holds one of these trades beside architect may have made what is inside. */
const ARTISTS: ReadonlySet<string> = new Set(['Q1028181', 'Q1281618']);

/**
 * What a creator did to a building, by the trades (`P106`) Wikidata gives
 * them, or null where these do not say. Michelangelo is an architect too, and
 * painted the Sistine Chapel, so an architect who is also a painter or a
 * sculptor is no answer.
 */
export function buildingRole(trades: readonly string[]): MakerRole | null {
  if (trades.some((trade) => ARTISTS.has(trade))) return null;
  if (trades.includes(ARCHITECT)) return 'architect';
  return trades.includes(CIVIL_ENGINEER) ? 'engineer' : null;
}

/** A building's makers: each creator under the role their trade gives, once, and the others left out. */
export function makersOfBuilding(makers: readonly Maker[], tradesOf: ReadonlyMap<string, readonly string[] | null>): Maker[] {
  const kept = makers.filter((maker) => maker.role !== 'creator');
  for (const maker of makers) {
    const role = maker.role === 'creator' && maker.item ? buildingRole(tradesOf.get(maker.item) ?? []) : null;
    if (role) addMaker(kept, { item: maker.item!, label: maker.label, role }, maker.attributed === true);
  }
  return kept;
}
