/**
 * Tests for what an object's History makes of the twenty acts its trail records.
 *
 * This screen is the only place several of them are readable at all: answering a point's
 * verdict takes the point off every list, taking a verdict back moves the row's note to
 * whoever took it, and the two cards that ask for a note promise it "in this object's
 * curation history" — so the wording that explained an answer survives here or nowhere
 * (#544). The card that destroys it says so and points here — a promise this file is what
 * keeps true.
 *
 * Both halves fail silently when they fall short of the table (#690, #691): the chip falls
 * through to the raw `admission_overridden` and the detail line returns null, so the
 * History says a machine word and nothing else about six acts that carry a curator's
 * own sentence.
 */

import { describe, it, expect } from 'vitest';
import { CURATION_LOG_ACTIONS } from '@tyr/shared/curationLog';
import {
  ACTION_LABELS, actionLabel, catalogueActor, catalogueMerge, formatLogDetails, takeableItems, takeablePair,
  takeableKeepOut, takeableSeriesAnswer,
} from './curationLog';

/** An entry as the controllers write it. */
function entry(action: string, details: Record<string, unknown>, kindId: number | null = null) {
  return { id: 1, action, details, curator_id: 1, kind_id: kindId, created_at: '2026-08-15T09:12:00Z' } as never;
}

describe('a point verdict in the object’s history', () => {
  it('names every verdict, so the row does not print a machine word', () => {
    // The fallback is `{ label: entry.action }`, which reads as `location_marked_former`
    // on a screen a curator is meant to read.
    for (const action of [
      'location_marked_former', 'location_marked_lost',
      'location_state_restored', 'location_missing_dismissed',
    ]) {
      expect(actionLabel(action)?.label).toBeTruthy();
      expect(actionLabel(action)?.label).not.toContain('location_');
    }
  });

  it('carries the note, which has no other screen once the verdict moves', () => {
    const line = formatLogDetails(entry('location_marked_lost', {
      recordId: 9101,
      placeId: 13211,
      membership: { old: 'present', new: 'present' },
      gone: { old: false, new: true },
      note: 'Demolished in the 2019 fire; the source still lists it',
    }));

    expect(line).toContain('Demolished in the 2019 fire');
    expect(line).toContain('13211');
  });

  it('does not repeat an axis the act never moved', () => {
    // `details` carries both axes whatever the verdict was about, so a formatter reading
    // them off would print `gone: false → false` beside a membership verdict. The
    // chip already names the transition.
    const line = formatLogDetails(entry('location_marked_former', {
      recordId: 9101,
      placeId: 13211,
      membership: { old: 'present', new: 'former' },
      gone: { old: false, new: false },
      note: null,
    }));

    expect(line).toBe('Place #13211');
  });

  it('names the correction beside the verdicts, being the same family and the same list', () => {
    // Left out, the History reads "Place: source dropped it" on one row and
    // `location_edited` on the next — the inconsistency naming four of five creates.
    expect(ACTION_LABELS.location_edited?.label).toBeTruthy();

    const line = formatLogDetails(entry('location_edited', {
      placeId: 13211,
      name: { old: 'Shahr-i-Zuhak', new: 'Shahr-e Zohak' },
    }));
    expect(line).toContain('Place #13211');
    expect(line).toContain('Shahr-e Zohak');
  });

  it('prints a moved place as a coordinate, not as [object Object]', () => {
    // A point edit records the move as a pair of objects, unlike every scalar the
    // object-level `edited` action carries — so the row that exists to say what moved is
    // the one shape the shared formatter could not render.
    const line = formatLogDetails(entry('location_edited', {
      placeId: 13211,
      location: { old: { lon: -2.93785, lat: 43.265974 }, new: { lon: -2.9378, lat: 43.2661 } },
    }));

    expect(line).not.toContain('[object Object]');
    expect(line).toContain('43.265974, -2.93785');
    expect(line).toContain('43.2661, -2.9378');
  });

  it('does not round a correction smaller than the writer’s tolerance away', () => {
    // Four decimals is about 11 m, which is right for naming where a place is and wrong
    // here: the catalogue's own case is 1.2 cm (#543), and a row saying X → X about a
    // move is worse than no row.
    const line = formatLogDetails(entry('location_edited', {
      placeId: 13211,
      location: {
        old: { lon: -2.93785, lat: 43.26597 },
        new: { lon: -2.93785, lat: 43.265973888 },
      },
    })) as string;
    const [before, after] = line.split('→');

    expect(before).not.toBe(after);
    expect(line).toContain('43.265973888');
  });

  it('words a founding the curator changed or took off as the Dates section reads it (#3174)', () => {
    const year = (y: number) => ({ year: y, month: null, day: null, span: null, circa: false });
    expect(formatLogDetails(entry('edited', { founded: { old: year(1930), new: year(1830) }, stoodFrom: { old: year(1930), new: year(1830) } })))
      .toBe('Founding: "1930" → "1830"\nStanding from: "1930" → "1830"');
    expect(formatLogDetails(entry('edited', { founded: { old: year(1560), new: null }, note: 'A palace, not an institution' })))
      .toBe('Founding: "1560" → "none"');
  });

  it('names what a start became where one side is an opening (#3355)', () => {
    const start = (y: number, opening: boolean) => ({ year: y, month: null, day: null, span: null, circa: false, opening });
    expect(formatLogDetails(entry('edited', { founded: { old: start(1902, true), new: start(1902, false) } })))
      .toBe('Founding: "opened 1902" → "founded 1902"');
    expect(formatLogDetails(entry('edited', { stoodFrom: { old: start(1926, true), new: start(1926, false) } })))
      .toBe('Standing from: "opened 1926" → "built 1926"');
  });

  it("words a kind's start and a use the curator changed as their Dates rows read them (#3133)", () => {
    const day = (y: number) => ({ year: y, month: null, day: null, span: null, circa: false });
    expect(formatLogDetails(entry('edited', { kindStart: { kind: 'Monuments & memorials', old: null, new: day(1966) } })))
      .toBe('In Monuments & memorials: "since it was built" → "since 1966"');
    const y = (year: number, month: number | null = null) => ({ year, month, day: null });
    expect(formatLogDetails(entry('edited', { use: { old: null, new: { what: 'mosque', from: y(786), until: y(1236), ended: true } } })))
      .toBe('Use: "none" → "A mosque from 786 until 1236"');
    expect(formatLogDetails(entry('edited', { use: { old: { what: 'cathedral', from: y(1236), until: null, ended: false }, new: null } })))
      .toBe('Use: "A cathedral since 1236" → "none"');
    // A month-only correction shows; an end on a day not known reads as the card's dates line does.
    expect(formatLogDetails(entry('edited', {
      use: { old: { what: 'church', from: y(1920), until: null, ended: true }, new: { what: 'church', from: y(1920, 6), until: null, ended: true } },
    }))).toBe('Use: "A church from 1920" → "A church from June 1920"');
  });

  it('says nothing for an act that records no fact', () => {
    expect(formatLogDetails(entry('added_to_region', { regionId: 4 }))).toBeNull();
  });
});

describe('every act the History can be handed', () => {
  // Which acts exist is the schema's answer, not this file's: the CHECK on
  // `experience_curation_log.action` is the closed list, `CURATION_LOG_ACTIONS` is
  // the one declaration both sides import (ADR-0065), held to that CHECK by a type
  // in the backend suite, and `ACTION_LABELS` is keyed by it — so a label missing
  // or invented is a type error before this file runs. What is checkable from here
  // is the quality of each label, for every act that exists.
  it.each(CURATION_LOG_ACTIONS)('says %s in words rather than in the column value',
    (action) => {
      const named = ACTION_LABELS[action];
      expect(named.label).toBeTruthy();
      expect(named.label).not.toBe(action);
      expect(named.label).not.toMatch(/_/);
      // The fallback's grey is what an unnamed action rendered as; a label wearing it
      // would be a row that looks answered for and is not.
      expect(named.color).not.toBe('#6B7280');
    });
});

describe('a verdict on the whole object', () => {
  // The point-level four and these four are deliberately distinct actions — the prefix is
  // what stops a component's departure reading as the whole site's (ADR-0026) — so the
  // History has to tell them apart on the chip.
  it('does not read as a verdict on one of its places', () => {
    for (const action of ['marked_former', 'marked_lost', 'state_restored', 'missing_dismissed'] as const) {
      expect(ACTION_LABELS[action]?.label).not.toContain('Place');
      expect(ACTION_LABELS[`location_${action}`]?.label).toContain('Place');
    }
  });

  it('carries the note the card promised would be kept with the answer', () => {
    // "Kept with your answer in this object's curation history", says the field on the
    // missing card. Until this, it was kept and shown nowhere.
    const line = formatLogDetails(entry('marked_lost', {
      membership: { old: 'present', new: 'present' },
      gone: { old: false, new: true },
      note: 'Demolished after the 2019 fire; the source still lists it',
    }));

    expect(line).toBe('“Demolished after the 2019 fire; the source still lists it”');
  });

  it('says nothing rather than repeating an axis the act never moved', () => {
    expect(formatLogDetails(entry('marked_former', {
      membership: { old: 'present', new: 'former' },
      gone: { old: false, new: false },
      note: null,
    }))).toBeNull();
  });
});

describe('an arrival answered with the kind it belongs in (#2213)', () => {
  it('names the other kind on both of its rows', () => {
    // The Monument to Peter I: arrived in Public art, belongs in Monuments & memorials.
    expect(formatLogDetails(entry('kind_added', {
      kind: 'Monuments & memorials', type: 'monument', note: 'a monument to a person',
      fromArrival: { kind: 'Public art', kindId: 3, stays: false },
    }, 6))).toBe('Into Monuments & memorials · monument — from its arrival in Public art, kept out there — “a monument to a person”');
    expect(formatLogDetails(entry('kind_added', {
      kind: 'Monuments & memorials', type: 'monument',
      fromArrival: { kind: 'Public art', kindId: 3, stays: true },
    }, 6))).toBe('Into Monuments & memorials · monument — from its arrival in Public art, asked to be published there too');
    expect(formatLogDetails(entry('arrival_refused', {
      note: 'a monument to a person', movedTo: { kind: 'Monuments & memorials', kindId: 6, type: 'monument' },
    }))).toBe('It belongs in Monuments & memorials instead — “a monument to a person”');
  });
});

describe('a verdict on a rule’s refusal', () => {
  it("says what the system recorded about an answer apart from the curator's words (#2195)", () => {
    // The pins the unread batch answer made were read as a list, and a script recorded
    // each outcome: its sentence is the system's, never quoted as the curator's.
    const line = formatLogDetails(entry('admission_pin_released', {
      reason: '17 Wikipedia editions: below the world tier’s line',
      systemNote: 'released when the batch answer of 14 September 2026 was read',
    }));

    expect(line).toBe('The rule said: 17 Wikipedia editions: below the world tier’s line\nRecorded by the system: released when the batch answer of 14 September 2026 was read');
  });

  it('keeps the objection and the curator’s answer to it', () => {
    // Both halves are the point: the rule's own words are how a bad rule is found in a
    // kind's history, and the note is why this curator agreed with it.
    const line = formatLogDetails(entry('admission_confirmed', {
      reason: 'not an art museum — painting-share: 0 painting(s) vs 2 sculptural work(s)',
      note: 'Sculpture park, and the works are the collection',
      published: false,
      locations: 0, treasureLinks: 0, treasures: 0,
    }));

    expect(line).toContain('The rule said: not an art museum');
    expect(line).toContain('“Sculpture park, and the works are the collection”');
  });

  it('says that overriding published the object, which is half of what it did', () => {
    // An override on a row nobody had passed makes it visible in the same transaction
    // (ADR-0025 § 4.5). A history that recorded only the admission would leave a curator
    // to infer the publication from the kind of act.
    const line = formatLogDetails(entry('admission_overridden', {
      reason: 'not an art museum — named by a monument',
      note: null,
      published: true,
      locations: 1, treasureLinks: 12, treasures: 12,
    })) as string;

    expect(line).toContain('Published');
    expect(line).toContain('1 point and 12 works now visible');
  });

  it('says whether later runs keep the answer, where the act recorded it (#1368)', () => {
    const kept = formatLogDetails(entry('admission_overridden', { reason: 'site, not a venue', pinned: true })) as string;
    const forNow = formatLogDetails(entry('admission_overridden', { reason: 'site, not a venue', pinned: false })) as string;
    const older = formatLogDetails(entry('admission_overridden', { reason: 'site, not a venue' })) as string;

    expect(kept).toContain('Remembered on later runs');
    expect(forNow).toContain('For now: the next run applies the rule again');
    expect(older).not.toMatch(/Remembered|For now/);
  });
});

describe('an edit of whom a place commemorates (#2144)', () => {
  it('names the subjects on both sides of the arrow, and an emptied list as nobody', () => {
    // The Monument to Minin and Pozharsky (Q187531) depicts Dmitry Pozharsky (Q15756) and Kuzma Minin (Q469785).
    const both = { via: 'depicts', subjects: [
      { item: 'Q15756', label: 'Dmitry Pozharsky', articleUrl: null },
      { item: 'Q469785', label: 'Kuzma Minin', articleUrl: null },
    ] };
    const line = formatLogDetails(entry('edited', {
      'subjects.commemorates': { old: both, new: { via: 'curator', subjects: [] } },
    })) as string;

    expect(line).not.toContain('[object Object]');
    expect(line).toBe('subjects.commemorates: "Dmitry Pozharsky, Kuzma Minin" → "(nobody)"');
  });

  it("says what a person did at their marker, so a correction of it alone reads as one (ADR-0279)", () => {
    // Giacomo Leopardi's marker in Naples, read as a home; he died there.
    const leopardi = (act: string, via: string) => ({ via, subjects: [{ item: 'Q172599', label: 'Giacomo Leopardi', articleUrl: null, acts: [act], near: false }] });
    expect(formatLogDetails(entry('edited', { 'subjects.commemorates': { old: leopardi('lived', 'map-subject'), new: leopardi('died', 'curator') } })))
      .toBe('subjects.commemorates: "Giacomo Leopardi lived here" → "Giacomo Leopardi died here"');
  });

  it('keeps the whole line, so a change of role alone still reads as one (#2485)', () => {
    // The Neptune Fountain's four rivers: the role stands past the fortieth character.
    const rivers = (role: string) => ({ via: 'curator', subjects: ['Rhine', 'Elbe', 'Oder', 'Vistula'].map(
      label => ({ item: label, label, articleUrl: null, role }),
    ) });
    const line = formatLogDetails(entry('edited', {
      'subjects.depicts': { old: { ...rivers('women'), subjects: [{ item: 'Neptune', label: 'Neptune', articleUrl: null }, ...rivers('women').subjects] },
        new: { ...rivers('men'), subjects: [{ item: 'Neptune', label: 'Neptune', articleUrl: null }, ...rivers('men').subjects] } },
    })) as string;

    expect(line).toBe('subjects.depicts: "Neptune; Rhine, Elbe, Oder and Vistula as women" → "Neptune; Rhine, Elbe, Oder and Vistula as men"');
  });
});

describe('a correction of World Heritage facts (#2648)', () => {
  it('names the fact as the cards do and writes its values in words: Seville\'s (vi) restored', () => {
    const line = formatLogDetails(entry('edited', {
      'heritage.criteria': { old: ['(i)', '(ii)', '(iii)'], new: ['(i)', '(ii)', '(iii)', '(vi)'] },
      'heritage.area': { old: null, new: 12 },
    })) as string;

    expect(line.split('\n')).toEqual([
      expect.stringMatching(/^inscription criteria: "Masterpiece of genius, .+" → ".+, Tied to events or ideas"$/),
      expect.stringMatching(/^.+: "Not given" → "12 ha"$/),
    ]);
    expect(line).not.toContain('heritage.');
  });

  it('writes UNESCO\'s stays taken or turned down in words, never as objects', () => {
    const stays = [{ from: { year: 2013, month: null, day: null }, ended: false, until: null }];
    const taken = formatLogDetails(entry('accepted_source', { fields: [{ field: 'heritage.danger', applied: stays }] })) as string;
    const refused = formatLogDetails(entry('declined_source', { fields: [{ field: 'heritage.danger', declined: stays }] })) as string;
    expect(taken).toMatch(/"Since 2013"$/);
    expect(refused).toMatch(/source proposed "Since 2013"$/);
    expect(taken + refused).not.toContain('[object Object]');
  });

  it('writes a held proposal\'s stays turned down in words', () => {
    const stays = [{ from: { year: 2013, month: null, day: null }, ended: false, until: null }];
    const line = formatLogDetails(entry('declined_held', { fields: [{ field: 'heritage.danger', declined: stays }] })) as string;
    expect(line).toContain('run proposed "Since 2013"');
  });
});

describe('an edit that replaced or removed the picture', () => {
  // Bamiyan's picture on the development catalogue, as the sync stored its credit.
  const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Bamiyan%20Valley2.jpg';
  const credit = {
    author: 'Carl Montgomery',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    detailsUrl: 'https://commons.wikimedia.org/wiki/File:Bamiyan_Valley2.jpg',
  };

  it('names the photographer whose credit went with the picture', () => {
    // The row `editExperience` writes when a curator empties the Image URL box and
    // saves (#696): the credit is recorded beside the picture, as an object — and the
    // line read `metadata.imageCredit: "[object Object]" → "(empty)"`, which leaves out
    // the one fact the credit rule exists to keep visible (ADR-0043).
    const line = formatLogDetails(entry('edited', {
      image_url: { old: PICTURE, new: null },
      'metadata.imageCredit': { old: credit, new: null },
    })) as string;

    expect(line).not.toContain('[object Object]');
    expect(line).toContain('metadata.imageCredit: "Carl Montgomery · CC BY 2.0" → "(empty)"');
  });

  it('reads on both sides of the arrow as the line under the picture does', () => {
    const line = formatLogDetails(entry('edited', {
      'metadata.imageCredit': {
        old: credit,
        new: { author: 'Stefan Kühn', license: 'CC BY-SA 3.0', licenseUrl: null, detailsUrl: null },
      },
    }));

    expect(line).toBe('metadata.imageCredit: "Carl Montgomery · CC BY 2.0" → "Stefan Kühn · CC BY-SA 3.0"');
  });

  it('calls a credit that names nobody empty, as it calls a value that is not there', () => {
    // A Commons file whose page names no author and no licence stores a credit of
    // four nulls; on screen that is the same absence as no credit at all.
    const line = formatLogDetails(entry('edited', {
      'metadata.imageCredit': {
        old: { author: null, license: null, licenseUrl: null, detailsUrl: null },
        new: credit,
      },
    }));

    expect(line).toBe('metadata.imageCredit: "(empty)" → "Carl Montgomery · CC BY 2.0"');
  });

  it('does not cut the licence off a long credit', () => {
    // Forty characters is where the other values are cut, and a Commons author
    // string is often longer than that on its own — Calakmul's photographer on the
    // development catalogue is forty-one — so the licence, which is the half that
    // binds, would be the part to go.
    const line = formatLogDetails(entry('edited', {
      'metadata.imageCredit': {
        old: { author: 'Pavel Kirillov from St.Petersburg, Russia', license: 'CC BY-SA 2.0', licenseUrl: null, detailsUrl: null },
        new: null,
      },
    })) as string;

    expect(line).toContain('Pavel Kirillov from St.Petersburg, Russia · CC BY-SA 2.0');
    expect(line).not.toContain('...');
  });
});

describe('a publication', () => {
  it('names the fields in the reader’s words, not the changeset’s', () => {
    // The card the curator read said "coordinates"; `location` is our word
    // for a column, and reads as a different subject.
    const line = formatLogDetails(entry('published', {
      scope: 'object',
      fields: ['location', 'imageUrl'],
      claimedFieldsSkipped: ['name'],
      fromSyncLogId: 64,
      locations: 0, treasureLinks: 0, treasures: 0,
    })) as string;

    expect(line).toContain('Applied: coordinates, picture');
    expect(line).toContain('Kept as curated: name');
    expect(line).not.toContain('location');
  });

  it('says what a one-row publication left waiting', () => {
    // The difference between publishing a proposal and publishing one row of six
    // (#722), which the counts cannot carry: the audit row records it for this
    // reader, and without the line the two entries read the same.
    const line = formatLogDetails(entry('published', {
      scope: 'fields',
      fields: ['name'], claimedFieldsSkipped: [],
      fromSyncLogId: 68, heldLeftOpen: 5,
      locations: 0, treasureLinks: 0, treasures: 0,
    })) as string;

    expect(line).toContain('Applied: name');
    expect(line).toContain('Left waiting: 5');
  });

  it('says nothing of the kind for a publication that answered the card', () => {
    const line = formatLogDetails(entry('published', {
      scope: 'object',
      fields: ['name'], claimedFieldsSkipped: [],
      fromSyncLogId: 68, heldLeftOpen: 0,
      locations: 0, treasureLinks: 0, treasures: 0,
    })) as string;

    expect(line).not.toContain('Left waiting');
  });

  it('counts the works once, having been given the same works twice', () => {
    // The link says a work has been passed *here*, the work says it has been passed at
    // all. Added, they would double a museum's release.
    const line = formatLogDetails(entry('published', {
      scope: 'contents',
      fields: [], claimedFieldsSkipped: [],
      locations: 3, treasureLinks: 12, treasures: 12,
    })) as string;

    expect(line).toContain('3 points and 12 works now visible');
    expect(line).not.toContain('24');
  });
});

describe('an answer to what a source proposed', () => {
  it('separates what landed now from what lands at the next sync', () => {
    // Five fields are written on the spot and the rest are handed back for the next run,
    // so an entry that printed a value for those would claim something that has not
    // happened yet.
    const line = formatLogDetails(entry('accepted_source', {
      fields: [
        { field: 'name', applied: 'Getbol, Korean Tidal Flats (Phase II)' },
        { field: 'location', appliesAtNextSync: true },
      ],
    })) as string;

    expect(line).toContain('name: "Getbol, Korean Tidal Flats (Phase II)"');
    expect(line).toContain('coordinates: at the next sync');
  });

  it('says why the other subject line changed when taking one moved a subject off it (#2476)', () => {
    // Republic Monument, Istanbul: Depicts taken with İnönü, so the dedication gave him up.
    const line = formatLogDetails(entry('accepted_source', {
      fields: [{ field: 'subjects.depicts', applied: { via: 'depicts', subjects: [{ item: 'Q183297', label: 'İsmet İnönü' }] } }],
      reconciled: [{ field: 'subjects.commemorates', written: { via: 'commemorates', subjects: [{ item: 'Q5152', label: 'Mustafa Kemal Atatürk' }] } }],
    })) as string;
    expect(line.split('\n')).toEqual([
      'depicts: "İsmet İnönü"', 'commemorates: now "Mustafa Kemal Atatürk", without the subjects listed under Depicts',
    ]);
    expect(formatLogDetails(entry('published', { fields: ['subjects.depicts'], reconciled: [{ field: 'subjects.commemorates', written: null }] })))
      .toContain('commemorates: now names nobody, without the subjects listed under Depicts');
  });

  it('records the credit that went with the picture', () => {
    // Accepting a picture deletes the credit the curator's own edit wrote, and the card
    // said nothing about a photographer.
    expect(formatLogDetails(entry('accepted_source', {
      fields: [{ field: 'imageUrl', applied: 'https://upload.wikimedia.org/x.jpg' }],
      releasedCredit: true,
    }))).toContain('Picture credit dropped with it');
  });

  it('keeps the proposal a curator refused, which is what they stood against', () => {
    expect(formatLogDetails(entry('declined_source', {
      fields: [{ field: 'subtitle', declined: 'A museum in Paris' }],
    }))).toBe('subtitle: source proposed "A museum in Paris"');
  });

  it('prints a refused 0 as 0, not as an absent value', () => {
    // The ranking counters are numbers, so this is an ordinary proposal in this
    // catalogue, not a hypothetical. Under `value || …` the row read "source
    // proposed "(empty)"" — the opposite claim about the works placed.
    const line = formatLogDetails(entry('declined_source', {
      fields: [{ field: 'metadata.artworkCount', declined: 0 }],
    })) as string;

    // The names are the facts' own (#570): where a value lives is what the card's
    // hint says, not a suffix on every mention of it.
    expect(line).toContain('works placed: source proposed "0"');
    expect(line).not.toContain('(empty)');
  });

  it('still calls a value that is not there empty', () => {
    expect(formatLogDetails(entry('accepted_source', {
      fields: [{ field: 'description', applied: '' }],
    }))).toBe('description: "(empty)"');
  });
});

describe('the catalogue\'s own merge (ADR-0086)', () => {
  it('is told from a curator\'s by its reason, not by a missing name', () => {
    expect(catalogueMerge({ action: 'merged', details: { reason: 'equal_wikidata_item', mergeId: 1 } })).toBe(true);
    expect(catalogueMerge({ action: 'merged', details: { reason: 'curator', mergeId: 2 } })).toBe(false);
    expect(catalogueMerge({ action: 'merge_undone', details: { mergeId: 1 } })).toBe(false);
  });
});

describe('a confirmed component item taken back (#1317)', () => {
  const confirmed = {
    id: 3, action: 'component_items_answered', created_at: '2026-10-09T18:00:00Z',
    details: {
      accepted: [
        { recordId: 501, point: 'Bologa', item: 'Q98501', label: 'Castrul Bologa', pictured: true },
        { recordId: 503, point: 'Gilău', item: 'Q98505', label: 'Castrul Gilău', pictured: false },
      ],
      refused: [{ recordId: 502, point: 'Buciumi', item: 'Q98503', label: 'Castrul Buciumi' }],
    },
  };
  const takenBack = {
    id: 4, action: 'component_item_taken_back', created_at: '2026-10-10T09:00:00Z',
    details: { recordId: 501, point: 'Bologa', item: 'Q98501', label: 'Castrul Bologa', cleared: ['image_url', 'description'] },
  };

  it('reads as the point, the item and what came off with it', () => {
    expect(formatLogDetails(entry('component_item_taken_back', takenBack.details)))
      .toBe('Bologa: Castrul Bologa (Q98501) taken back; the picture and the description came off with it');
    expect(formatLogDetails(entry('component_item_taken_back', { ...takenBack.details, cleared: ['metadata.wikipediaUrl', 'metadata.website'] })))
      .toBe('Bologa: Castrul Bologa (Q98501) taken back; the Wikipedia article and the official website came off with it');
    expect(formatLogDetails(entry('component_item_taken_back', { ...takenBack.details, cleared: [] })))
      .toBe('Bologa: Castrul Bologa (Q98501) taken back');
  });

  it("says a field changed to another site's choice of the part's item, not that it came off", () => {
    expect(formatLogDetails(entry('component_item_taken_back', { ...takenBack.details, cleared: [], followed: ['image_url'] })))
      .toBe("Bologa: Castrul Bologa (Q98501) taken back; the picture now from the item another site's curator chose");
  });

  it('names the component by its record where the line holds no name, and only the item where it holds neither', () => {
    expect(formatLogDetails(entry('component_item_taken_back', { ...takenBack.details, point: null, cleared: [] })))
      .toBe('Component #501: Castrul Bologa (Q98501) taken back');
    expect(formatLogDetails(entry('component_items_answered', {
      accepted: [{ locationId: 7001, point: null, item: 'Q98501', label: 'Castrul Bologa' }], refused: [],
    }))).toBe('Castrul Bologa (Q98501) confirmed');
  });

  it('offers each confirmed item back until a later row took it back', () => {
    expect(takeableItems(confirmed, [confirmed]).map(c => c.item)).toEqual(['Q98501', 'Q98505']);
    expect(takeableItems(confirmed, [takenBack, confirmed]).map(c => c.item)).toEqual(['Q98505']);
    // A turned-down candidate was never the point's; a take-back row offers nothing itself.
    expect(takeableItems(takenBack, [takenBack, confirmed])).toEqual([]);
  });

  it("offers the catalogue's refusals on Jev's reading back, and never a curator's (#3139)", () => {
    const catalogue = {
      id: 6, action: 'component_items_answered', created_at: '2026-12-19T10:00:00Z',
      details: {
        accepted: [],
        refused: [{ recordId: 744, point: 'Pöchlarn – Kastell Hufeisenturm Ost', item: 'Q38119485', label: 'Burgerturm, Pöchlarn' }],
        catalogue: 'reading',
      },
    };
    expect(takeableItems(catalogue, [catalogue])).toEqual([{
      recordId: 744, item: 'Q38119485', point: 'Pöchlarn – Kastell Hufeisenturm Ost', label: 'Burgerturm, Pöchlarn', refusal: true,
    }]);
    // The curator's row above turned Buciumi down: that no stays.
    expect(takeableItems(confirmed, [confirmed]).map(c => c.refusal)).toEqual([false, false]);
    const reopened = {
      id: 7, action: 'component_item_taken_back', created_at: '2026-12-19T11:00:00Z',
      details: { recordId: 744, point: 'Pöchlarn – Kastell Hufeisenturm Ost', item: 'Q38119485', label: 'Burgerturm, Pöchlarn', refusal: true },
    };
    expect(takeableItems(catalogue, [reopened, catalogue])).toEqual([]);
    expect(formatLogDetails(entry('component_item_taken_back', reopened.details)))
      .toBe('Pöchlarn – Kastell Hufeisenturm Ost: Burgerturm, Pöchlarn (Q38119485) no longer refused; asked again');
  });

  it('is not fooled by a take-back older than the confirmation, which took back an earlier confirmation', () => {
    // Bologa confirmed, taken back, confirmed again: the second confirmation is still open.
    // Ordered by the log's id, not the timestamp, which two rows can share.
    const again = { ...confirmed, id: 5, created_at: '2026-10-10T09:00:00Z' };
    expect(takeableItems(again, [again, takenBack, confirmed]).map(c => c.item)).toEqual(['Q98501', 'Q98505']);
  });
});

describe("the catalogue's own acts in the history (ADR-0086, ADR-0141)", () => {
  it("says how sure Jev was where the catalogue took an item off a component, and names it for the place parted from it (ADR-0301)", () => {
    expect(formatLogDetails(entry('component_items_answered', {
      accepted: [], catalogue: 'reading',
      refused: [{ recordId: 773, point: 'Trelleborg', item: 'Q2451282', label: 'Trelleborg', confidence: 0.99 }],
    }))).toBe('Trelleborg: Trelleborg (Q2451282) not it, Jev sure at 0.99');
    expect(catalogueActor({ action: 'separated', details: { kind: 'Archaeology', catalogue: 'other-place' } }))
      .toBe('The catalogue, as the item is another place');
    expect(catalogueActor({ action: 'separated', details: { kind: 'Archaeology' } })).toBeNull();
  });

  it('names the catalogue for its merge and its acceptance of an exact component candidate, and nobody else', () => {
    expect(catalogueActor({ action: 'merged', details: { reason: 'equal_wikidata_item', mergeId: 1 } }))
      .toBe('The catalogue — one Wikidata item');
    // The Nagatsuka Kofun's item, the point's own name 7 m off (#1839).
    expect(catalogueActor({ action: 'component_items_answered', details: { accepted: [], refused: [], catalogue: 'exact' } }))
      .toBe('The catalogue — the same name at the point');
    // The Rashti caravanserai's item, which Jev read as the same place, sure of it (#1408, ADR-0264).
    expect(catalogueActor({ action: 'component_items_answered', details: { accepted: [], refused: [], catalogue: 'reading' } }))
      .toBe("The catalogue, on Jev's reading");
    expect(catalogueActor({ action: 'component_items_answered', details: { accepted: [], refused: [] } })).toBeNull();
    expect(catalogueActor({ action: 'merged', details: { reason: 'curator', mergeId: 2 } })).toBeNull();
    // Aqua Claudia refused by the Archaeology run that had let it in (#2650).
    expect(catalogueActor({ action: 'admission_changed', details: null })).toBe('A run');
    expect(actionLabel('admission_changed')?.label).toBe('Taken out by a run');
    // The I-35W Mississippi River bridge let in by the Bridges run, gone since 2007 (#2682).
    const datedEnd = { catalogue: 'dated-end', endProperty: 'P576', endYear: 2007 };
    expect(catalogueActor({ action: 'published', details: datedEnd })).toBe('A run');
    expect(catalogueActor({ action: 'published', details: { fields: [] } })).toBeNull();
    expect(formatLogDetails(entry('published', datedEnd))).toBe('Gone since 2007, as Wikidata dates it');
    expect(formatLogDetails(entry('published', { ...datedEnd, endYear: -226 }))).toBe('Gone since 226 BC, as Wikidata dates it');
  });
});

/**
 * Matera's World Heritage site (202) and the Sassi di Matera (15334): Wikidata's
 * item for the Sassi (Q2350404) states P361 "part of" the site's (Q55739617), so
 * the pass answers the pair itself (#1991, ADR-0150).
 */
describe("a near pair's part of, read off Wikidata and taken back (#1991)", () => {
  const fromWikidata = {
    id: 7, action: 'merge_proposal_answered',
    details: {
      proposalId: 51, otherId: 15334, otherName: 'Sassi di Matera', answer: 'part_of', partId: 15334, catalogue: 'wikidata',
      statement: { property: 'P361', subject: 'Q2350404', value: 'Q55739617' },
    },
  };
  const takenBack = {
    id: 8, action: 'merge_proposal_taken_back',
    details: { proposalId: 51, otherId: 15334, otherName: 'Sassi di Matera', answer: 'part_of', partId: 15334, catalogue: 'wikidata' },
  };

  it('names the catalogue and the statement, each item by the place it is the item of', () => {
    expect(catalogueActor(fromWikidata)).toBe('The catalogue — Wikidata');
    expect(formatLogDetails(entry('merge_proposal_answered', fromWikidata.details))).toBe(
      'Sassi di Matera (#15334): part of this place\n'
      + "Wikidata: its item Q2350404 states “part of” (P361) this place's item Q55739617",
    );
    // The same relation stated the other way round, by the whole's item.
    expect(formatLogDetails(entry('merge_proposal_answered', {
      ...fromWikidata.details, statement: { property: 'P527', subject: 'Q55739617', value: 'Q2350404' },
    }))).toBe(
      'Sassi di Matera (#15334): part of this place\n'
      + "Wikidata: this place's item Q55739617 states “has part” (P527) its item Q2350404",
    );
  });

  it('names both places of a pair answered one place, whichever id the merge kept (#2829)', () => {
    const one = { proposalId: 61, otherId: 41532, otherName: 'The main chapel (Dzordzor)', answer: 'one', placeName: 'Dzordzor Chapel' };
    expect(formatLogDetails(entry('merge_proposal_answered', one))).toBe('Dzordzor Chapel and The main chapel (Dzordzor) (#41532): one place');
    expect(formatLogDetails(entry('merge_proposal_answered', { ...one, placeName: undefined })))
      .toBe('The main chapel (Dzordzor) (#41532): one place with this one');
  });

  it("reads a curator's answer as before, with no statement and nobody but the curator", () => {
    const curator = { ...fromWikidata.details, catalogue: undefined, statement: undefined };
    expect(catalogueActor({ action: 'merge_proposal_answered', details: curator })).toBeNull();
    expect(formatLogDetails(entry('merge_proposal_answered', curator))).toBe('Sassi di Matera (#15334): part of this place');
  });

  it('reads the take-back as the answer it took back', () => {
    expect(actionLabel('merge_proposal_taken_back')?.label).toBe('Answer taken back');
    expect(formatLogDetails(entry('merge_proposal_taken_back', takenBack.details)))
      .toBe('Sassi di Matera (#15334): part of this place — taken back from Wikidata, asked again');
    expect(formatLogDetails(entry('merge_proposal_taken_back', { ...takenBack.details, answer: 'two', partId: undefined, catalogue: undefined })))
      .toBe('Sassi di Matera (#15334): two places — taken back, asked again');
  });

  it("reads a curator's no to lying within on either place's history, and its take-back (#2125)", () => {
    const no = { proposalId: 61, otherId: 41138, otherName: 'Palace Square', answer: 'two', foundBy: 'within', innerId: 11642, outerId: 41138 };
    expect(formatLogDetails(entry('merge_proposal_answered', no))).toBe('Palace Square (#41138): this place is not within it');
    const fromSquare = { ...no, otherId: 11642, otherName: 'Alexander Column' };
    expect(formatLogDetails(entry('merge_proposal_answered', fromSquare))).toBe('Alexander Column (#11642): not within this place');
    expect(formatLogDetails(entry('merge_proposal_taken_back', no))).toBe('Palace Square (#41138): this place is not within it — taken back');
  });

  it('offers a part of or two places back until a later row for the pair, never one place', () => {
    expect(takeablePair(fromWikidata, [fromWikidata])).toBe(51);
    expect(takeablePair(fromWikidata, [takenBack, fromWikidata])).toBeNull();
    const two = { id: 9, action: 'merge_proposal_answered', details: { ...takenBack.details, answer: 'two', catalogue: undefined } };
    // Taken back and answered again by a curator: the newer answer is the one offered.
    expect(takeablePair(two, [two, takenBack, fromWikidata])).toBe(51);
    expect(takeablePair(fromWikidata, [two, takenBack, fromWikidata])).toBeNull();
    expect(takeablePair({ id: 10, action: 'merge_proposal_answered', details: { proposalId: 52, answer: 'one', mergeId: 3 } }, [])).toBeNull();
    expect(takeablePair(takenBack, [takenBack])).toBeNull();
  });

  // Saint Basil's Cathedral answered two places by names beside Red Square, then said not to lie within it (#3206).
  it("offers a curator's two places back once a no to lying within that replaced it is taken back", () => {
    const pair = { proposalId: 71, otherId: 12204, otherName: "Saint Basil's Cathedral" };
    const two = { id: 40, action: 'merge_proposal_answered', details: { ...pair, answer: 'two' } };
    const replaced = { foundBy: 'words', answeredBy: 5, answeredAt: '2026-12-01T10:00:00Z', catalogue: false };
    const no = {
      id: 41, action: 'merge_proposal_answered',
      details: { ...pair, answer: 'two', foundBy: 'within', innerId: 12204, outerId: 12203, replaced },
    };
    const noTakenBack = {
      id: 42, action: 'merge_proposal_taken_back', details: { ...pair, answer: 'two', foundBy: 'within', innerId: 12204, outerId: 12203 },
    };
    // The no stands: it is the one to take back.
    expect(takeablePair(two, [two, no])).toBeNull();
    expect(takeablePair(no, [two, no])).toBe(71);
    // Taken back, the no gives the names' answer back, which is then the one to take back.
    expect(takeablePair(two, [noTakenBack, no, two])).toBe(71);
    expect(takeablePair(no, [noTakenBack, no, two])).toBeNull();
    expect(takeablePair(noTakenBack, [noTakenBack, no, two])).toBeNull();
    // As often as a curator says no and takes it back.
    const again = { ...no, id: 43 };
    const againTakenBack = { ...noTakenBack, id: 44 };
    expect(takeablePair(two, [two, no, noTakenBack, again])).toBeNull();
    expect(takeablePair(two, [two, no, noTakenBack, again, againTakenBack])).toBe(71);
    // The given-back answer taken back opens the pair: nothing is left to take back.
    const twoTakenBack = { id: 45, action: 'merge_proposal_taken_back', details: { ...pair, answer: 'two' } };
    const all = [two, no, noTakenBack, twoTakenBack];
    expect(all.map(row => takeablePair(row, all))).toEqual([null, null, null, null]);
    // A no that replaced nothing, or logged before it named what it replaced, is deleted when taken back.
    for (const lone of [null, undefined]) {
      const rows = [two, { ...no, details: { ...no.details, replaced: lone } }, noTakenBack];
      expect(rows.map(row => takeablePair(row, rows))).toEqual([null, null, null]);
    }
  });

  it('offers nothing once an answer is taken back directly', () => {
    const two = { id: 50, action: 'merge_proposal_answered', details: { proposalId: 72, otherId: 15334, otherName: 'Sassi di Matera', answer: 'two' } };
    const rows = [two, { id: 51, action: 'merge_proposal_taken_back', details: { ...two.details } }];
    expect(rows.map(row => takeablePair(row, rows))).toEqual([null, null]);
  });

  it("offers a series answer back until a later act of the place's own question, never a folded place's (#2126)", () => {
    const answered = { id: 20, action: 'series_question_answered', folded_id: null };
    expect(takeableSeriesAnswer(answered, [answered])).toBe(true);
    expect(takeableSeriesAnswer(answered, [{ id: 21, action: 'series_question_taken_back', folded_id: null }, answered])).toBe(false);
    // The Catacombs of Priscilla, folded in, had a question of its own answered later.
    expect(takeableSeriesAnswer(answered, [{ id: 22, action: 'series_question_answered', folded_id: 42028 }, answered])).toBe(true);
    expect(formatLogDetails(entry('series_question_taken_back', { answer: 'not_series', withdrawn: [], askedAgain: true })))
      .toBe('One place, taken back: asked again');
    expect(formatLogDetails(entry('series_question_taken_back', { answer: 'not_series', withdrawn: [], askedAgain: false })))
      .toBe('One place, taken back');
  });

  it('names the place a series answer said it is the same place as, and leaves its take-back to the merge (#2126)', () => {
    const details = { proposalId: 8, answer: 'same_place', mergeId: 61, sameAs: { id: 14132, name: 'Mortuary Temple of Ramesses III' } };
    expect(formatLogDetails(entry('series_question_answered', details))).toBe('The same place as Mortuary Temple of Ramesses III');
    const answered = { id: 23, action: 'series_question_answered', folded_id: null, details };
    expect(takeableSeriesAnswer(answered, [answered])).toBe(false);
  });

  it("reads the World Heritage list's answer as the catalogue's, with what it rests on, and offers it back (ADR-0260)", () => {
    const details = {
      proposalId: 163, answer: 'series', members: [{ id: 17305, name: 'Daisen Kofun' }, { id: 17306, name: 'Kamiishizu Misanzai Kofun' }],
      catalogue: 'world-heritage-list',
      basis: { siteId: 1341, components: 19, offered: 20, siteName: 'Mozu-Furuichi Kofun Group: Mounded Tombs of Ancient Japan' },
    };
    expect(formatLogDetails(entry('series_question_answered', details))).toBe(
      'A group of places: Daisen Kofun, Kamiishizu Misanzai Kofun\n'
      + 'The World Heritage list: 19 of the 20 places Wikidata names as its parts are components of '
      + 'Mozu-Furuichi Kofun Group: Mounded Tombs of Ancient Japan',
    );
    expect(catalogueActor({ action: 'series_question_answered', details })).toBe('The catalogue, from the World Heritage list');
    // A curator's answer names its curator, and carries no basis.
    expect(catalogueActor({ action: 'series_question_answered', details: { proposalId: 8, answer: 'series', members: [] } })).toBeNull();
    const answered = { id: 24, action: 'series_question_answered', folded_id: null, details };
    expect(takeableSeriesAnswer(answered, [answered])).toBe(true);
    expect(formatLogDetails(entry('series_question_taken_back', {
      answer: 'series', withdrawn: [{ id: 17305, name: 'Daisen Kofun' }, { id: 17306, name: 'Kamiishizu Misanzai Kofun' }],
      askedAgain: true, catalogue: 'world-heritage-list',
    }))).toBe('A group of places from the World Heritage list, taken back: 2 parts left it, asked again');
  });
});

/**
 * Two rock shelters of Barranc de l'Infern, lines 874-197 and 874-190 of the
 * Rock Art of the Mediterranean Basin, at the list's one point for all of
 * them: the pass answers the pair two places from the list (#3162, ADR-0272).
 * The first is listed as "Conj. 3 abrigo IIl", the line its source spells.
 */
describe("a near pair the catalogue answers two places on Jev's reading (ADR-0291)", () => {
  const details = { proposalId: 1616, otherId: 20768, otherName: 'Plaza Mayor', answer: 'two', catalogue: 'reading' };
  const answered = { id: 41, action: 'merge_proposal_answered', details };

  it("names the catalogue and the reading, and what it answered", () => {
    expect(catalogueActor(answered)).toBe("The catalogue, on Jev's reading");
    expect(formatLogDetails(entry('merge_proposal_answered', details))).toBe('Plaza Mayor (#20768): two places');
    // The word on another act of the pair names no actor: a curator took the answer back.
    expect(catalogueActor({ action: 'merge_proposal_taken_back', details })).toBeNull();
  });

  it("offers it back, and reads the take-back as Jev's reading taken back", () => {
    expect(takeablePair(answered, [answered])).toBe(1616);
    const takenBack = { id: 42, action: 'merge_proposal_taken_back', details };
    expect(takeablePair(answered, [takenBack, answered])).toBeNull();
    expect(formatLogDetails(entry('merge_proposal_taken_back', details)))
      .toBe("Plaza Mayor (#20768): two places — taken back from Jev's reading, asked again");
  });
});

describe("a near pair the World Heritage list answers two places (ADR-0272)", () => {
  const details = {
    proposalId: 961, otherId: 4809, otherName: "Barranc de l'Infern Conj. 3, abrigo III", answer: 'two',
    catalogue: 'world-heritage-list',
    basis: { siteId: 4092, siteName: 'Rock Art of the Mediterranean Basin on the Iberian Peninsula', ref: '874-197', otherRef: '874-190' },
  };
  const answered = { id: 31, action: 'merge_proposal_answered', details };

  it('names the catalogue and the two lines of the site it rests on, this place\'s first', () => {
    expect(catalogueActor(answered)).toBe('The catalogue, from the World Heritage list');
    expect(formatLogDetails(entry('merge_proposal_answered', details))).toBe(
      "Barranc de l'Infern Conj. 3, abrigo III (#4809): two places\n"
      + 'The World Heritage list: two components of Rock Art of the Mediterranean Basin on the Iberian Peninsula, 874-197 and 874-190',
    );
  });

  it('says nothing it cannot read of a basis, and reads a curator\'s two places as before', () => {
    expect(formatLogDetails(entry('merge_proposal_answered', { ...details, basis: { siteName: 'Rock Art', ref: '874-197' } })))
      .toBe("Barranc de l'Infern Conj. 3, abrigo III (#4809): two places");
    const curator = { ...details, catalogue: undefined, basis: undefined };
    expect(catalogueActor({ action: 'merge_proposal_answered', details: curator })).toBeNull();
    expect(formatLogDetails(entry('merge_proposal_answered', curator))).toBe("Barranc de l'Infern Conj. 3, abrigo III (#4809): two places");
    // The list's word on another act names no actor of the list.
    expect(catalogueActor({ action: 'merge_proposal_taken_back', details })).toBeNull();
  });

  it('offers it back, and reads the take-back as the list\'s answer taken back', () => {
    expect(takeablePair(answered, [answered])).toBe(961);
    const takenBack = { id: 32, action: 'merge_proposal_taken_back', details: { ...details, basis: undefined } };
    expect(takeablePair(answered, [takenBack, answered])).toBeNull();
    expect(formatLogDetails(entry('merge_proposal_taken_back', takenBack.details)))
      .toBe("Barranc de l'Infern Conj. 3, abrigo III (#4809): two places — taken back from the World Heritage list, asked again");
    expect(formatLogDetails(entry('merge_proposal_taken_back', { ...takenBack.details, catalogue: 'elsewhere' })))
      .toBe("Barranc de l'Infern Conj. 3, abrigo III (#4809): two places — taken back, asked again");
  });

  it("offers the list's answer back, still the list's, once a curator's no to lying within that replaced it is taken back (#3206)", () => {
    const pair = { proposalId: 961, otherId: 4809, otherName: details.otherName };
    const replaced = { foundBy: 'similar', answeredBy: null, answeredAt: '2026-12-20T03:50:00Z', catalogue: true };
    const no = {
      id: 33, action: 'merge_proposal_answered', details: { ...pair, answer: 'two', foundBy: 'within', innerId: 4808, outerId: 4809, replaced },
    };
    const noTakenBack = {
      id: 34, action: 'merge_proposal_taken_back', details: { ...pair, answer: 'two', foundBy: 'within', innerId: 4808, outerId: 4809 },
    };
    const rows = [answered, no, noTakenBack];
    expect(rows.map(row => takeablePair(row, rows))).toEqual([961, null, null]);
    expect(catalogueActor(answered)).toBe('The catalogue, from the World Heritage list');
  });
});

describe('a curator\'s answer to the border ask (#2999)', () => {
  it('says which side, the border reported, or where the point moved', () => {
    expect(formatLogDetails(entry('border_answered', { placeId: 39585, answer: 'stands', regionId: 1, regionName: 'Borski' })))
      .toBe('In Borski, where its point is');
    expect(formatLogDetails(entry('border_answered', {
      placeId: 37657, answer: 'line', regionId: 1, regionName: 'Nakhchivan', sideRegionId: 2, sideRegionName: 'West Azarbaijan',
    }))).toBe('The border is drawn off: it is in West Azarbaijan, not Nakhchivan');
    expect(formatLogDetails(entry('border_answered', {
      placeId: 39585, answer: 'moved', regionId: 1, regionName: 'Borski',
      location: { old: { lon: 22.6666667, lat: 44.6166667 }, new: { lon: 22.6667, lat: 44.625 } },
    }))).toBe('The point was off: moved to 44.6250°N, 22.6667°E');
    expect(formatLogDetails(entry('border_answered', { answer: 'nonsense' }))).toBeNull();
  });
});

describe("a site's curator's answer on where a find comes from (#2242)", () => {
  it('names the find and the answer, and a no that takes a link back', () => {
    expect(formatLogDetails(entry('find_site_answered', {
      treasureId: 501, find: 'Dendera zodiac', answer: 'confirmed', wasConfirmed: false,
    }))).toBe('Dendera zodiac comes from here');
    expect(formatLogDetails(entry('find_site_answered', {
      treasureId: 502, find: 'The Yellow House', answer: 'refused', wasConfirmed: false,
    }))).toBe('The Yellow House does not come from here');
    expect(formatLogDetails(entry('find_site_answered', {
      treasureId: 501, find: 'Dendera zodiac', answer: 'refused', wasConfirmed: true,
    }))).toBe('Dendera zodiac unlinked from here');
  });
});

describe("a curator's answer to a crowded city (#2282)", () => {
  it('names the pin, a hand-back and a refusal apart, beside where the rule had the place', () => {
    expect(formatLogDetails(entry('crowding_answered', {
      kind: 'Squares & streets', answer: 'list', pin: 'list', ruleCrowded: true,
    }))).toBe("Kept in Squares & streets's list — the rule had it in the shadow");
    expect(formatLogDetails(entry('crowding_answered', {
      kind: 'Squares & streets', answer: 'clear', pin: null, ruleCrowded: false,
    }))).toBe("Handed back to Squares & streets's rule — the rule had it in the list");
    // "Don't take" clears a standing pin too; the history says it was a refusal, not a hand-back.
    expect(formatLogDetails(entry('crowding_answered', {
      kind: 'Squares & streets', answer: 'refuse', pin: null, ruleCrowded: true,
    }))).toBe('Kept out of Squares & streets, its crowding pin cleared — the rule had it in the shadow');
  });
});

/**
 * A pair one Wikidata item proposed (#2126): Khajuraho's temple group in
 * Places of worship (13685) and the World Heritage site (170), Baalbek's
 * Archaeology entry (14736) and the site (644), and the Mausoleum of the First
 * Qin Emperor (15044) and the site's part 441-001 (37374).
 */
describe('a pair one Wikidata item proposed (#2126)', () => {
  const shared = (more: Record<string, unknown>) => ({ proposalId: 81, foundBy: 'shared_item', ...more });

  it('reads each of the four answers in its own words', () => {
    expect(formatLogDetails(entry('merge_proposal_answered', shared({
      otherId: 170, otherName: 'Khajuraho Group of Monuments', answer: 'one', mergeId: 9,
    })))).toBe('Khajuraho Group of Monuments (#170): the same group, this place folded into it');
    expect(formatLogDetails(entry('merge_proposal_answered', shared({
      otherId: 644, otherName: 'Baalbek', answer: 'part_of', partId: 14736,
    })))).toBe('Baalbek (#644): this place is part of it');
    expect(formatLogDetails(entry('merge_proposal_answered', shared({
      otherId: 481, otherName: 'Mausoleum of the First Qin Emperor', answer: 'one_with_part', mergeId: 10,
      withPartId: 37374, withPartName: 'Mausoleum of the First Qin Emperor (Lintong)',
    })))).toBe(
      'Mausoleum of the First Qin Emperor (#481): the same place as its part Mausoleum of the First Qin Emperor (Lintong) (#37374)',
    );
    expect(formatLogDetails(entry('merge_proposal_answered', shared({ otherId: 644, otherName: 'Baalbek', answer: 'two' }))))
      .toBe('Baalbek (#644): unrelated');
  });

  it('offers a take-back for a part of and unrelated, and leaves a merge to its own undo', () => {
    const row = (id: number, answer: string) => ({ id, action: 'merge_proposal_answered', details: shared({ answer, otherId: 644 }) });
    expect(takeablePair(row(1, 'part_of'), [])).toBe(81);
    expect(takeablePair(row(2, 'two'), [])).toBe(81);
    expect(takeablePair(row(3, 'one'), [])).toBeNull();
    expect(takeablePair(row(4, 'one_with_part'), [])).toBeNull();
  });
});

describe("a part's item named on its own card (#1944)", () => {
  const part = (replaced: string | null) => ({ recordId: 118333, site: 'Frontiers of the Roman Empire – The Lower German Limes', ref: '1631-076', replaced, fields: [] });

  it('says which item the part is now, and which one it replaced', () => {
    expect(formatLogDetails(entry('identifier_settled', {
      scheme: 'wikidata', value: 'Q111511952', verdict: 'identifies', part: part('Q23048'),
    }))).toBe('This part is Q111511952, not Q23048');
  });

  it('says an item came off, and that the item went back to the run', () => {
    expect(formatLogDetails(entry('identifier_settled', {
      scheme: 'wikidata', value: 'Q23048', verdict: 'removed', part: part(null),
    }))).toBe('Q23048 taken off this part');
    expect(formatLogDetails(entry('identifier_settled', {
      scheme: 'wikidata', value: null, verdict: 'derived', part: part(null),
    }))).toBe('This part’s item left to the run again');
  });

  it("says the run's item, or no item, was kept as the curator's, never that an item replaced itself", () => {
    expect(formatLogDetails(entry('identifier_settled', {
      scheme: 'wikidata', value: 'Q23048', verdict: 'identifies', part: part('Q23048'),
    }))).toBe('This part is Q23048, kept as a curator’s choice');
    expect(formatLogDetails(entry('identifier_settled', {
      scheme: 'wikidata', value: null, verdict: 'removed', part: part(null),
    }))).toBe('This part has no item, kept as a curator’s choice');
  });
});

describe('a keep-out taken back from its row (#3084)', () => {
  it("offers the membership back where the server says the keep-out still stands, and nothing where it does not", () => {
    // The server asks the whole log (`takeable`): an answer after the keep-out that this
    // curator's scope does not read still settles it, though no row of this log says so.
    expect(takeableKeepOut({ takeable: true, membership_id: 7101 })).toBe(7101);
    expect(takeableKeepOut({ takeable: false, membership_id: 7101 })).toBeNull();
    expect(takeableKeepOut({ takeable: false, membership_id: null })).toBeNull();
  });
});

describe('an answer to a run\'s visit question (#1770, #3085)', () => {
  it('says a refusal, a keep, and whether a place read as gone went or still stands', () => {
    expect(formatLogDetails(entry('visit_question_answered', { answer: 'refused', kind: 'Public art' })))
      .toBe('Refused from Public art: nothing to see');
    expect(formatLogDetails(entry('visit_question_answered', { answer: 'kept', kind: 'Public art', note: 'a mural' })))
      .toBe('Kept in Public art — “a mural”');
    expect(formatLogDetails(entry('visit_question_answered', { answer: 'gone', kind: 'Public art' })))
      .toBe('Answered that it is gone');
    expect(formatLogDetails(entry('visit_question_answered', { answer: 'stands', kind: 'Public art' })))
      .toBe('Answered that it is still there');
    expect(formatLogDetails(entry('visit_question_answered', { answer: 'maybe' }))).toBeNull();
  });
});

it('identifies the exact set on both confirmation and withdrawal', () => {
  const line = (certified: boolean) => formatLogDetails(entry('edited', {
    groupCertification: { certified, members: [22188, 22161] },
  }));
  expect(line(true)).toBe('Confirmed the complete list · 2 places · #22188, #22161');
  expect(line(false)).toBe('Removed the group visit total · 2 places · #22188, #22161');
});

describe('an answer to a source\'s held dates that says the place stood in ruins (#3135)', () => {
  const answered = (details: Record<string, unknown>) => formatLogDetails(entry('held_period_answered', { answer: 'no', ...details }));

  it('names the ruin the answer wrote, since the end or over the gap', () => {
    expect(answered({ inRuinsSince: true, ruinWritten: true }))
      .toBe("Kept the dates readers see for the place — in ruins since the source's end");
    expect(answered({ ruinStood: true, ruinWritten: true }))
      .toBe("Kept the dates readers see for the place — its ruin stood in the source's gap");
  });

  it('says a ruin the place\'s dates did not take was not written, and keeps a plain no as it was', () => {
    expect(answered({ inRuinsSince: true, ruinWritten: false }))
      .toBe("Kept the dates readers see for the place — in ruins since the source's end, not written: it does not fit the place's dates");
    expect(answered({})).toBe('Kept the dates readers see for the place');
  });
});
