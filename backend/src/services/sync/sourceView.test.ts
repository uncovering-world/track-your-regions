import { describe, expect, it } from 'vitest';
import type { Maker } from '@tyr/shared/makers';
import type { Reading, ShownReading } from '../../db/shownReading.js';
import { asThePlaceWouldShow, reportedArticle, withItsAcceptedValues, type ViewRecord } from './sourceView.js';

/**
 * The run's half of what a place shows (ADR-0287): the record the diff, the gate
 * and the claims see. What a place would show is derived in SQL and run against
 * PostgreSQL in `db/shownValues.db.test.ts`; this pins what TypeScript makes of
 * the answer. The Dome of the Rock, as Archaeology reads it.
 */

const COMMONS = 'https://commons.wikimedia.org/wiki/Special:FilePath/';
const ARTICLE = 'https://en.wikipedia.org/wiki/Dome_of_the_Rock';

const WEBSITE = 'https://www.domeoftherock.example/';

const RECORD: ViewRecord = {
  name: 'Dome of the Rock',
  subtitle: 'Shrine built by the Umayyads in 691-692',
  imageUrl: `${COMMONS}Archaeology.jpg`,
  lon: 35.2433,
  lat: 31.7781,
  metadata: { wikidataQid: 'Q9480', imageCredit: { artist: 'Archaeology photographer' }, wikipediaUrl: ARTICLE, website: WEBSITE },
};

const HOLDS: Reading = {
  name: 'Dome of the Rock', subtitle: 'Islamic shrine on the Temple Mount', imageUrl: `${COMMONS}Worship.jpg`,
  imageCredit: { artist: 'Worship photographer' }, wikipediaUrl: null, website: null, makers: [], lon: 35.2353, lat: 31.7781,
};

/** What the place would show with the run's own reading first in every field. */
const OWN: ShownReading = {
  name: RECORD.name, subtitle: RECORD.subtitle, imageUrl: RECORD.imageUrl, imageCredit: RECORD.metadata.imageCredit,
  wikipediaUrl: ARTICLE, website: WEBSITE, makers: [], lon: RECORD.lon, lat: RECORD.lat, onOutline: false,
};

describe('asThePlaceWouldShow', () => {
  it("is the run's own record where the run's source comes first", () => {
    expect(asThePlaceWouldShow(RECORD, HOLDS, OWN, [])).toEqual(RECORD);
  });

  it('is what another source gives where it comes first, a picture with its credit', () => {
    const written = asThePlaceWouldShow(RECORD, HOLDS, { ...OWN, ...HOLDS, wikipediaUrl: ARTICLE, website: WEBSITE }, []);
    expect(written).toEqual({
      ...RECORD, subtitle: HOLDS.subtitle, imageUrl: HOLDS.imageUrl, lon: HOLDS.lon,
      metadata: { ...RECORD.metadata, imageCredit: HOLDS.imageCredit },
    });
  });

  it("names the makers the place would show, a claimed list's only from the source shown, and none for a run that reads none (#3549)", () => {
    const [HIS, OTHERS] = ['Q9450301', 'Q9450302'].map((item): Maker[] => [{ item, label: item, role: 'architect' }]);
    const read = { ...RECORD, makers: HIS };
    const makersOf = (record: ViewRecord, given: Maker[], claims: string[] = []) =>
      asThePlaceWouldShow(record, { ...HOLDS, makers: [] }, { ...OWN, makers: given }, claims).makers;
    expect(makersOf(read, OTHERS)).toEqual(OTHERS);
    expect(makersOf(read, HIS, ['makers'])).toEqual(HIS);
    expect(makersOf(read, OTHERS, ['makers'])).toEqual([]);
    expect(makersOf(RECORD, OTHERS)).toBeUndefined();
  });

  it('empties what no source gives any more, the credit, the article and the website as keys', () => {
    const written = asThePlaceWouldShow(RECORD, HOLDS, { ...OWN, subtitle: null, imageUrl: null, imageCredit: null, wikipediaUrl: null, website: null }, []);
    expect(written).toMatchObject({ subtitle: null, imageUrl: null });
    expect(written.metadata).toEqual({ wikidataQid: 'Q9480' });
  });

  it('is what the place holds where no source would stand behind it, and invents no 0°, 0° (#2766)', () => {
    const written = asThePlaceWouldShow(RECORD, { ...HOLDS, lon: null, lat: null }, null, []);
    expect(written).toMatchObject({ subtitle: HOLDS.subtitle, imageUrl: HOLDS.imageUrl, lon: RECORD.lon, lat: RECORD.lat });
    expect(written.metadata).not.toHaveProperty('wikipediaUrl');
  });

  it("sets the run's own value beside a claim, and never another source's", () => {
    const claims = ['name', 'subtitle'];
    const holds = { ...HOLDS, name: "A curator's name" };
    const shown = { ...OWN, subtitle: 'What Places of worship calls it' };
    expect(asThePlaceWouldShow(RECORD, holds, shown, claims)).toMatchObject({ name: RECORD.name, subtitle: HOLDS.subtitle });
  });

  it('leaves the photographer of a picture a curator claimed, whatever credit the run carries', () => {
    expect(asThePlaceWouldShow(RECORD, HOLDS, OWN, ['image_url']).metadata.imageCredit).toEqual(HOLDS.imageCredit);
  });
});

describe('reportedArticle', () => {
  it("is the record's article, and nothing where it has none", () => {
    expect(reportedArticle(RECORD)).toBe(ARTICLE);
    expect(reportedArticle({ metadata: {} })).toBeNull();
    expect(reportedArticle({ metadata: { wikipediaUrl: '' } })).toBeNull();
    expect(reportedArticle({ metadata: { wikipediaUrl: 42 } })).toBeNull();
  });
});

describe('what is accepted of an item already (ADR-0341)', () => {
  const [FIRST, OTHER_SITE] = [`${COMMONS}A.jpg`, 'https://www.domeoftherock.example/en/'];
  const accepted = { imageUrl: `${COMMONS}B.jpg`, imageCredit: { artist: 'Photographer of B' }, website: OTHER_SITE };
  const reading = (stated?: ViewRecord['stated']): ViewRecord => ({ ...RECORD, imageUrl: FIRST, stated });
  const BOTH = { imageUrl: [FIRST, accepted.imageUrl], website: [WEBSITE, OTHER_SITE] };

  it('is reported while the item states it, the picture with the credit it was accepted under', () => {
    const read = withItsAcceptedValues(reading(BOTH), accepted, []);
    expect(read).toMatchObject({ imageUrl: accepted.imageUrl, metadata: { imageCredit: accepted.imageCredit, wikipediaUrl: ARTICLE, website: OTHER_SITE } });
  });

  it('gives way once it left the item, which is a real change on Wikidata', () => {
    const own = { imageUrl: FIRST, metadata: { website: WEBSITE, imageCredit: RECORD.metadata.imageCredit } };
    expect(withItsAcceptedValues(reading({ imageUrl: [FIRST], website: [WEBSITE] }), accepted, [])).toMatchObject(own);
    expect(withItsAcceptedValues(reading(), accepted, [])).toMatchObject(own);
    expect(withItsAcceptedValues(reading(BOTH), { imageUrl: null, imageCredit: null, website: null }, [])).toMatchObject(own);
  });

  it("leaves the credit of a curator's own picture", () => {
    const read = withItsAcceptedValues(reading(BOTH), accepted, ['image_url']);
    expect(read.metadata.imageCredit).toEqual(RECORD.metadata.imageCredit);
  });
});
