/**
 * The hover card of an object's own pin says what it said before the region's
 * batch stopped repeating the row on it (#657). The card reads the pin's name
 * (`locationName`) and picture (`pointPicture`) off the marker, so a marker
 * built from the slim pin joined to its row (`listedPinsBy`) must be the marker
 * the full pin built. Seville Cathedral, listed as a place of worship with its
 * own pin, and a World Heritage part of it, beside its site's other places.
 */

import { describe, expect, it } from 'vitest';
import { buildExperienceMarkers } from './buildMarkers';
import { listedPinsBy, type Experience, type ExperienceLocation, type RegionExperienceLocation } from '../../api/experiences';
import { pointPicture } from '../../utils/pointPicture';

const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Catedral%20de%20Sevilla.jpg';
const CREDIT = {
  author: 'A', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  detailsUrl: 'https://commons.wikimedia.org/wiki/File:Catedral_de_Sevilla.jpg', attributionRequired: true,
};

const CATHEDRAL = {
  id: 1175, name: 'Seville Cathedral', subtitle: null, kind_id: 4, kind_name: 'Places of worship', kind_priority: 4,
  type: 'cathedral', kinds: [{ kind_id: 4, kind_name: 'Places of worship', kind_priority: 4, type: 'cathedral', source_id: 4 }],
  image_url: PICTURE, image_credit: CREDIT, longitude: -5.993, latitude: 37.386, location_count: 2, has_parts: true,
  cast_group: false, leaf_count: 1,
} as unknown as Experience;

const at = (id: number, longitude: number) => ({
  id, experience_id: 1175, longitude, latitude: 37.386, approximate: null, in_region: true,
});

/** The pins as the batch sent them in full: the own pin repeating its row, and a part. */
const FULL: ExperienceLocation[] = [
  { ...at(1175, -5.993), name: 'Seville Cathedral', external_ref: null, image_url: null, image_credit: null, own_pin: true },
  { ...at(1176, -5.991), name: 'Giralda', external_ref: '383-002', image_url: PICTURE, image_credit: CREDIT },
];

/** The same pins as the batch sends them now: the own pin says nothing its row says. */
const SLIM: RegionExperienceLocation[] = [
  { ...at(1175, -5.993), own_pin: true },
  FULL[1],
];

function hoverOf(pins: Record<number, ExperienceLocation[]>) {
  return buildExperienceMarkers([CATHEDRAL], pins, new Set()).map(marker => ({
    id: marker.id,
    locationName: marker.locationName,
    picture: pointPicture(marker.experience, marker.location),
  }));
}

describe("an own pin's hover card (#657)", () => {
  it('pictures the place as the full pin did, and names no part: the pin is the cathedral', () => {
    const joined = listedPinsBy({ 1175: SLIM }, id => (id === CATHEDRAL.id ? CATHEDRAL : undefined));
    expect(hoverOf(joined)).toEqual(hoverOf({ 1175: FULL }));
    expect(hoverOf(joined)[0]).toMatchObject({ locationName: null, picture: { imageUrl: PICTURE } });
  });
});
