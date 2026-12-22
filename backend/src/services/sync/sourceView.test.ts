import { describe, expect, it } from 'vitest';
import type { Reading, ShownReading } from '../../db/shownReading.js';
import { asThePlaceWouldShow, reportedArticle, withItsAcceptedPicture, type ViewRecord } from './sourceView.js';

/**
 * The run's half of what a place shows (ADR-0287): the record the diff, the gate
 * and the claims see. What a place would show is derived in SQL and run against
 * PostgreSQL in `db/shownValues.db.test.ts`; this pins what TypeScript makes of
 * the answer. The Dome of the Rock, as Archaeology reads it.
 */

const COMMONS = 'https://commons.wikimedia.org/wiki/Special:FilePath/';
const ARTICLE = 'https://en.wikipedia.org/wiki/Dome_of_the_Rock';

const RECORD: ViewRecord = {
  name: 'Dome of the Rock',
  subtitle: 'Shrine built by the Umayyads in 691-692',
  imageUrl: `${COMMONS}Archaeology.jpg`,
  lon: 35.2433,
  lat: 31.7781,
  metadata: { wikidataQid: 'Q9480', imageCredit: { artist: 'Archaeology photographer' }, wikipediaUrl: ARTICLE },
};

const HOLDS: Reading = {
  name: 'Dome of the Rock', subtitle: 'Islamic shrine on the Temple Mount', imageUrl: `${COMMONS}Worship.jpg`,
  imageCredit: { artist: 'Worship photographer' }, wikipediaUrl: null, lon: 35.2353, lat: 31.7781,
};

/** What the place would show with the run's own reading first in every field. */
const OWN: ShownReading = {
  name: RECORD.name, subtitle: RECORD.subtitle, imageUrl: RECORD.imageUrl, imageCredit: RECORD.metadata.imageCredit,
  wikipediaUrl: ARTICLE, lon: RECORD.lon, lat: RECORD.lat, onOutline: false,
};

describe('asThePlaceWouldShow', () => {
  it("is the run's own record where the run's source comes first", () => {
    expect(asThePlaceWouldShow(RECORD, HOLDS, OWN, [])).toEqual(RECORD);
  });

  it('is what another source gives where it comes first, a picture with its credit', () => {
    const written = asThePlaceWouldShow(RECORD, HOLDS, { ...OWN, ...HOLDS, wikipediaUrl: ARTICLE }, []);
    expect(written).toEqual({
      ...RECORD, subtitle: HOLDS.subtitle, imageUrl: HOLDS.imageUrl, lon: HOLDS.lon,
      metadata: { ...RECORD.metadata, imageCredit: HOLDS.imageCredit },
    });
  });

  it('empties what no source gives any more, the credit and the article as keys', () => {
    const written = asThePlaceWouldShow(RECORD, HOLDS, { ...OWN, subtitle: null, imageUrl: null, imageCredit: null, wikipediaUrl: null }, []);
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

describe('the picture accepted of an item (ADR-0130)', () => {
  const FIRST = `${COMMONS}A.jpg`;
  const accepted = { imageUrl: `${COMMONS}B.jpg`, imageCredit: { artist: 'Photographer of B' } };
  const reading = (itemPictures?: string[]): ViewRecord => ({ ...RECORD, imageUrl: FIRST, itemPictures });

  it("is the one reported while it is one of the item's pictures, with the credit it was accepted under", () => {
    const read = withItsAcceptedPicture(reading([FIRST, accepted.imageUrl]), accepted, []);
    expect(read).toMatchObject({ imageUrl: accepted.imageUrl, metadata: { imageCredit: accepted.imageCredit, wikipediaUrl: ARTICLE } });
  });

  it('gives way once it left the item, which is a real change on Wikidata', () => {
    expect(withItsAcceptedPicture(reading([FIRST]), accepted, []).imageUrl).toBe(FIRST);
    expect(withItsAcceptedPicture(reading(), accepted, []).imageUrl).toBe(FIRST);
    expect(withItsAcceptedPicture(reading([FIRST]), { imageUrl: null, imageCredit: null }, []).imageUrl).toBe(FIRST);
  });

  it("leaves the credit of a curator's own picture", () => {
    const read = withItsAcceptedPicture(reading([FIRST, accepted.imageUrl]), accepted, ['image_url']);
    expect(read.metadata.imageCredit).toEqual(RECORD.metadata.imageCredit);
  });
});
