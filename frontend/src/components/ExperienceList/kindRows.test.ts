import { describe, expect, it } from 'vitest';
import type { Experience } from '../../api/experiences';
import { nameInKind } from '../../utils/placeKinds';
import { cardAboveGroups, echoRows, groupByEveryKind, homeGroupsOf, homeKindOf, rowsByKindName, rowsOf, withPeople } from './kindRows';

/** The Capitoline Museums once merged, beside a museum in one kind. */
const CAPITOLINE = {
  id: 6214, name: 'Capitoline Museums', kind_id: 2, kind_name: 'Art Museums', kind_priority: 2, type: null,
  kinds: [
    { kind_id: 2, kind_name: 'Art Museums', kind_priority: 2, type: null, source_id: 2 },
    { kind_id: 5, kind_name: 'Archaeology', kind_priority: 5, type: 'museum', source_id: 5 },
  ],
} as Experience;
const DORIA = {
  id: 6229, name: 'Galleria Doria Pamphilj', kind_id: 2, kind_name: 'Art Museums', kind_priority: 2, type: null,
  kinds: [{ kind_id: 2, kind_name: 'Art Museums', kind_priority: 2, type: null, source_id: 2 }],
} as Experience;

const names = (rows: Experience[]) => rows.map(row => `${row.name}:${row.kind_id}`);

describe('a place in the group of every kind it is offered in', () => {
  it('lists the place under each of its kinds, as that kind shows it, and counts it in each', () => {
    const groups = groupByEveryKind([CAPITOLINE, DORIA]);

    expect(groups.map(group => group.kindName)).toEqual(['Art Museums', 'Archaeology']);
    expect(names(groups[0].experiences)).toEqual(['Capitoline Museums:2', 'Galleria Doria Pamphilj:2']);
    expect(groups[1].experiences).toEqual([expect.objectContaining({ id: 6214, kind_id: 5, type: 'museum' })]);
    expect(rowsByKindName([CAPITOLINE, DORIA])).toEqual(new Map([['Art Museums', 2], ['Archaeology', 1]]));
  });

  it("lists a kind's group by the names the kind calls its places (ADR-0281)", () => {
    const famous = { kind_id: 11, kind_name: "Famous people's places", kind_priority: 11, type: 'birthplace', source_id: 14 };
    const marx = { id: 1, name: 'Karl Marx: lived here', ...famous, kinds: [famous] } as unknown as Experience;
    const manor = {
      id: 2, name: 'Woolsthorpe Manor', kind_id: 6, kind_name: 'Monuments & memorials', kind_priority: 6, type: null,
      kinds: [
        { kind_id: 6, kind_name: 'Monuments & memorials', kind_priority: 6, type: null, source_id: 6 },
        { ...famous, place_name: 'Isaac Newton: born here (Woolsthorpe Manor)' },
      ],
    } as unknown as Experience;

    const [monuments, places] = groupByEveryKind([marx, manor]);
    expect(monuments.experiences.map(row => nameInKind(row))).toEqual(['Woolsthorpe Manor']);
    expect(places.experiences.map(row => nameInKind(row))).toEqual([
      'Isaac Newton: born here (Woolsthorpe Manor)', 'Karl Marx: lived here',
    ]);
  });

  it('opens the card in the first kind, and keeps the other row folded', () => {
    const groups = groupByEveryKind([CAPITOLINE]);
    const echoes = echoRows(groups, 6214, null);

    expect(echoes.has(groups[0].experiences[0])).toBe(false);
    expect(echoes.has(groups[1].experiences[0])).toBe(true);
  });

  it('moves the card to the kind the reader opened it from, for the open place only', () => {
    const groups = groupByEveryKind([CAPITOLINE]);
    const opened = echoRows(groups, 6214, 5);
    expect(opened.has(groups[1].experiences[0])).toBe(false);
    expect(opened.has(groups[0].experiences[0])).toBe(true);

    // Another place is open: the Capitoline Museums keep their first kind as home.
    expect(echoRows(groups, 6229, 5).has(groups[0].experiences[0])).toBe(false);
  });

  it('opens the card above the groups for a place in several kinds opened from its pin (#1262)', () => {
    expect(cardAboveGroups([CAPITOLINE, DORIA], 6214, null)).toBe(CAPITOLINE);
    // Opened from a row: the card is in that kind's row instead.
    expect(cardAboveGroups([CAPITOLINE, DORIA], 6214, 5)).toBeNull();
    // A place in one kind opens in its row, as it always has.
    expect(cardAboveGroups([CAPITOLINE, DORIA], 6229, null)).toBeNull();
    expect(cardAboveGroups([CAPITOLINE, DORIA], null, null)).toBeNull();
  });

  it('makes every row of that place an echo, and leaves the other places alone', () => {
    const groups = groupByEveryKind([CAPITOLINE, DORIA]);
    const echoes = echoRows(groups, 6214, null, true);
    const capitolineRows = groups.flatMap(group => group.experiences).filter(row => row.id === 6214);

    expect(capitolineRows).toHaveLength(2);
    for (const row of capitolineRows) expect(echoes.has(row)).toBe(true);
    expect(echoes.has(groups[0].experiences[1])).toBe(false);
  });

  it('opens in the first kind where the place is not offered in the one asked for', () => {
    expect(homeKindOf(CAPITOLINE, 4)).toBe(2);
    expect(homeKindOf(CAPITOLINE, 5)).toBe(5);
  });

  it('lists a row that carries no kinds under its own, as before the field', () => {
    const cached = { ...DORIA, kinds: undefined } as unknown as Experience;
    const groups = groupByEveryKind([cached]);
    expect(names(groups[0].experiences)).toEqual(['Galleria Doria Pamphilj:2']);
    expect(echoRows(groups, null, null).size).toBe(0);
  });

  it('keeps every row the same object across rebuilds, the place\'s own where the kind is its own', () => {
    // ExperienceListItem is memoised on its row and the groups are rebuilt on every pan.
    const first = groupByEveryKind([CAPITOLINE, DORIA]);
    const again = groupByEveryKind([CAPITOLINE, DORIA]);

    expect(first[0].experiences[0]).toBe(CAPITOLINE);
    expect(first[0].experiences[1]).toBe(DORIA);
    expect(again[1].experiences[0]).toBe(first[1].experiences[0]);
  });
});

describe('a group\'s places, the best known first', () => {
  /** A place of worship in Rome with its fame there, listed by name as the list answers. */
  const church = (id: number, name: string, fame: number | null) => ({
    id, name, kind_id: 4, kind_name: 'Places of worship', kind_priority: 4, type: 'church',
    kinds: [{ kind_id: 4, kind_name: 'Places of worship', kind_priority: 4, type: 'church', source_id: 4, fame }],
  }) as Experience;

  it('opens on the best known, a place not measured yet after the measured, and keeps name order among equals', () => {
    const listed = [
      church(1, 'Abbey of Monte Cassino', 0.62),
      church(2, 'Archbasilica of St. John Lateran', 0.9),
      church(3, 'New chapel', null),
      church(4, 'Pantheon', 0.97),
      church(5, "St. Peter's Basilica", 0.99),
      church(6, 'Santa Maria Maggiore', 0.9),
    ];
    expect(groupByEveryKind(listed)[0].experiences.map(row => row.name)).toEqual([
      "St. Peter's Basilica", 'Pantheon', 'Archbasilica of St. John Lateran', 'Santa Maria Maggiore',
      'Abbey of Monte Cassino', 'New chapel',
    ]);
  });

  it('keeps the list\'s name order in a kind that measures no fame', () => {
    expect(names(groupByEveryKind([DORIA, CAPITOLINE])[0].experiences))
      .toEqual(['Galleria Doria Pamphilj:2', 'Capitoline Museums:2']);
  });
});

describe('a place of two people, a row under each (#3462)', () => {
  const FAMOUS = "Famous people's places";
  const famous = { kind_id: 11, kind_name: FAMOUS, kind_priority: 14, type: 'residence', source_id: 14 };
  const life = (qid: string, label: string) => ({ qid, label, acts: ['lived'], near: false });
  const [GRILLPARZER, EICHENDORFF] = ['Q154438', 'Q77204'];
  /** The house in Herrengasse in Vienna where Franz Grillparzer lived after Joseph von Eichendorff. */
  const HERRENGASSE = {
    id: 500, name: 'Franz Grillparzer and Joseph Freiherr von Eichendorff: lived here', ...famous, kinds: [famous],
    marked_lives: [life(GRILLPARZER, 'Franz Grillparzer'), life(EICHENDORFF, 'Joseph Freiherr von Eichendorff')],
  } as unknown as Experience;
  const GRUENANGERGASSE = {
    id: 501, name: 'Franz Grillparzer: lived here', ...famous, kinds: [famous], marked_lives: [life(GRILLPARZER, 'Franz Grillparzer')],
  } as unknown as Experience;

  const groups = withPeople(groupByEveryKind([HERRENGASSE, GRUENANGERGASSE, DORIA]));
  const famousGroup = groups.find(group => group.kindName === FAMOUS)!;
  const homes = (echoes: Set<Experience>) => rowsOf(famousGroup).filter(row => !echoes.has(row)).map(row => `${row.id}:${row.under_person}`);

  it('counts the place once and draws it under each', () => {
    expect(famousGroup.experiences.map(({ id }) => id)).toEqual([500, 501]);
    expect(rowsOf(famousGroup).map(row => `${row.id}:${row.under_person}`))
      .toEqual([`500:${GRILLPARZER}`, `501:${GRILLPARZER}`, `500:${EICHENDORFF}`]);
  });

  it('leaves every other kind as it was', () => {
    expect(groups.find(group => group.kindName === 'Art Museums')?.byPerson).toBeUndefined();
  });

  it('opens the card under the first person, and under the one it was opened from', () => {
    expect(homes(echoRows(groups, null, null))).toEqual([`500:${GRILLPARZER}`, `501:${GRILLPARZER}`]);
    expect(homes(echoRows(groups, 500, null))).toEqual([`500:${GRILLPARZER}`, `501:${GRILLPARZER}`]);
    expect(homes(echoRows(groups, 500, 11, false, EICHENDORFF))).toEqual([`501:${GRILLPARZER}`, `500:${EICHENDORFF}`]);
    // Another place is open: this one keeps its home.
    expect(homes(echoRows(groups, 501, 11, false, EICHENDORFF))).toEqual([`500:${GRILLPARZER}`, `501:${GRILLPARZER}`]);
    // The place no longer names the person it was opened under.
    expect(homes(echoRows(groups, 500, 11, false, 'Q41390'))).toEqual([`500:${GRILLPARZER}`, `501:${GRILLPARZER}`]);
  });

  it('finds the group of a card opened under the second person', () => {
    const home = homeGroupsOf(groups, echoRows(groups, 500, 11, false, EICHENDORFF));
    expect(home.find(group => group.experiences.some(({ id }) => id === 500))?.kindName).toBe(FAMOUS);
  });

  it('has every row an echo while the place\'s card stands above the groups', () => {
    const both = { ...HERRENGASSE, kinds: [{ ...famous, kind_id: 6, kind_name: 'Monuments & memorials', kind_priority: 6 }, famous] } as unknown as Experience;
    const inBoth = withPeople(groupByEveryKind([both]));
    expect(inBoth.flatMap(rowsOf)).toHaveLength(3);
    const above = echoRows(inBoth, 500, null, true);
    expect(above.size).toBe(3);
    // So no group holds the card, and none is unfolded for it.
    expect(homeGroupsOf(inBoth, above).flatMap(group => group.experiences)).toEqual([]);
    // Its card's home is its first kind, so no person's row is one until it is opened there.
    expect(echoRows(inBoth, null, null).size).toBe(2);
  });
});
