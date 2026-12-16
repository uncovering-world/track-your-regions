/**
 * The World Federation of Great Towers' members that are skyscrapers (#3075),
 * a list source of the kind's observation decks
 * (`docs/sources/global/great-towers.md`). The federation admits a tower or a
 * building whose deck is open to visitors, so a member is a witness that its
 * building has one. A list of members, not a survey: a deck that is no member
 * is read from the other witnesses (`decks.ts`).
 *
 * Read by hand from `www.great-towers.com/towers` (allowed in
 * `docs/sources/site-access.md`) and kept here, never fetched by a run: the
 * page lists 51 members, 31 of them towers, a television tower or a lookout
 * that Towers holds (the Kuantan 188 and Henan Tower among them), and 20 decks
 * on a skyscraper. Each member is filed under the building's item, never the
 * deck's: Top of the Rock is on 30 Rockefeller Plaza, 360 Chicago on 875 North
 * Michigan Avenue, Busan X the Sky on Haeundae LCT The Sharp. The list is read
 * again by hand once a year.
 */

/** The day the members' page was read. */
export const GREAT_TOWERS_READ = '2026-12-16';

/** The members that are skyscrapers, by the building's item, with the member as the federation names it. */
export const GREAT_TOWERS_SKYSCRAPERS: ReadonlyMap<string, string> = new Map([
  ['Q12495', 'Burj Khalifa'],
  ['Q83101', 'Taipei 101'],
  ['Q83063', 'Petronas Twin Towers'],
  ['Q5460511', 'Sky Tower Bucharest'],
  ['Q494895', 'Lotte World Tower, Seoul Sky'],
  ['Q336246', 'Mirador Torre Glòries'],
  ['Q947870', 'Mirador Torre Latino'],
  ['Q217727', '360 Chicago'],
  ['Q116847270', 'The Highline, Warsaw'],
  ['Q317034', 'Sky100 Hong Kong'],
  ['Q9188', 'Empire State Building'],
  ['Q29294', 'Skydeck, Willis Tower'],
  ['Q680614', 'Top of the Rock'],
  ['Q270407', 'Eureka Tower, Melbourne Skydeck'],
  ['Q323767', 'Montparnasse Tower'],
  ['Q5961370', 'Busan X the Sky'],
  ['Q1077308', 'Free Sky, Ping An Finance Center'],
  ['Q18547', 'Shanghai Tower'],
  ['Q55908607', 'Raffles City Chongqing'],
  ['Q867340', 'Vancouver Lookout, Harbour Centre'],
]);
