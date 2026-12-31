/**
 * What the catalogue client's calls answer (ADR-0066): the success bodies of the
 * endpoints `frontend/src/api/experiences.ts` calls, declared once.
 *
 * Each exported schema is the type of the same name in the web's generated client, and
 * the handler sends its body through `respond()`, which holds it to the schema.
 *
 * Imports are held to the list in the header of `curation.ts` beside this
 * file, which also says why.
 */

import { z } from 'zod/v4';
import { CHECK_VALUES } from '../../db/schema.generated.js';
import { TEXT_SOURCES } from '@tyr/shared/textCredits';
import { LINK_ENDINGS, LISTING_ENDINGS, PLACE_ENDINGS } from '@tyr/shared/lifetime';
import { ImageCredit, ImageShape, ListedImageCredit } from './imageCredit.js';
import { PicturedCopy, SharedPicture, WorkArticle } from './workFields.js';
import { PlaceLine } from './placeCards.js';
import {
  AttributedArtists, CommemoratedSubject, InscriptionTyped, LeadingLife, ListedPersonPortrait, MarkedLife, PersonKnownWorldwide, PersonPortrait, PlaceMaker, PortraitChoice,
} from './placePeople.js';
import { ListedKind, PlaceKind } from './placeKind.js';
import { AddressTyped, PlaceAddress } from './placeAddress.js';
import { ClosureMark, PartClosure, PartSeason, SeasonMark } from './openingMarks.js';
import { OldMeridian } from './oldMeridian.js';
import { Websites } from './website.js';
import { CommonsCredit, OutlineFacts } from './placeOutline.js';
import { EndDay, ExperienceRegionRef, ReplacementPlace } from './replacement.js';
import { LinkedPlace, OtherCasts } from './linkedPlace.js';

/** Whose text the description is, which the reader is shown beside it (ADR-0149). */
export const DescriptionSource = z.enum(TEXT_SOURCES).nullable().describe(
  "Whose text the description is, such as `unesco` for the World Heritage Centre's paragraph (CC BY-SA 4.0), which a"
  + ' reader is shown with its credit (ADR-0149). Null for a curator\'s own text, or where there is no description.',
);

/** Whether the description is a curator's edit of that source's text, credited as an adaptation (ADR-0149). */
const DescriptionAdapted = z.boolean().describe(
  "Whether the description is a curator's edit of its source's text, which the credit calls an adaptation (ADR-0149).",
);

/** A timestamp as the wire carries it: the handler converts the driver's `Date`. */
const timestamp = z.iso.datetime({ offset: true }).nullable();

/**
 * One place's picture and its credit, for a card that shows nothing else of it
 * (the world map's hover card, #927): light on purpose, since it is asked once
 * per pin the pointer rests on.
 */
const PictureWithCredit = {
  image_url: z.string().nullable().describe('A Commons file or a file we host; null where there is none.'),
  image_credit: ImageCredit.nullable().describe('Whose photograph it is, shown with it; null where none was found.'),
};
export const ExperiencePicture = z.strictObject({
  ...PictureWithCredit,
  life: LeadingLife.nullable().describe('Whose face stands for a place of a famous person\'s life (#3836); null on any other place, and where that person has no portrait.'),
  part: z.strictObject(PictureWithCredit).nullable()
    .describe('The asked place\'s own picture, where the object shows it as one of its places, a serial site\'s part (`pinPictureSql`); null where no place was asked, the object itself was, or it does not show it.'),
});
export type ExperiencePicture = z.infer<typeof ExperiencePicture>;

export const WorkVenue = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  kind: z.string().nullable().describe('The kind the museum is listed under.'),
  externalId: z.string().describe("The source's own id for the place. Two venues with one id are one place listed under two kinds (#755)."),
  onShow: z.boolean().describe('Whether readers are shown the work in this museum today.'),
}).describe('A museum that hangs a work, as a curator correcting the work is told of it.');
export type WorkVenue = z.infer<typeof WorkVenue>;

const Approximate = z.enum(CHECK_VALUES.source_records.reported_location_rough).nullable().describe(
  'Why the source placed it only roughly, null where it did not or a curator has placed it (#1853):'
  + ' `whole-minute`, its coordinates given to the whole minute of arc, often a kilometre or more from the place;'
  + ' `shared`, one point several components of the site share. A reader is told (#1912).',
);

/**
 * Where a reader finds a place (ADR-0232 decision 3): the place's pin, or a
 * leaf's pin where a whole shows its places, as both location reads send it.
 * A place holds one coordinate, so a place is one row: Seville's site is its
 * three components' pins and none of its own. These are the keys a pin is
 * drawn, keyed and hovered by; what only a card's list of places reads is the
 * object's own read's (`ExperienceLocationDetail`, #657).
 */
export const ExperienceLocation = z.strictObject({
  id: z.number().int().describe('The place whose pin this is: the object itself, or one of its leaves, such as a component of a serial site.'),
  experience_id: z.number().int().describe('The object that shows the pin.'),
  name: z.string().nullable().describe(
    'What the place is called, which the pin\'s hover card names; null for a component the list named nothing, which is'
    + ' labelled by its reference.',
  ),
  external_ref: z.string().nullable().describe("The World Heritage list's reference of a component, such as `1739-005`."),
  longitude: z.number().describe('To six decimals, about a decimetre on the ground.'),
  latitude: z.number().describe('To six decimals.'),
  approximate: Approximate,
  in_region: z.boolean().describe('Whether the place is placed in the region the read was asked about. True where none was named.'),
  own_pin: z.literal(true).optional().describe(
    "Present, and true, where the pin is the object's own. Absent where the object shows it as the pin of a place"
    + " inside it, as a serial site shows its components (#2534). One place two listed objects show, such as Seville"
    + " Cathedral under the cathedral and under its World Heritage site, is one pin, which opens the object it is own"
    + ' to. Sent only when true, so the parts\' pins carry no key.',
  ),
  image_url: z.string().nullable().describe(
    "A part's own picture, which its pin's hover card shows: a World Heritage component's Wikidata picture, a Commons"
    + ' file (#1270, #1946), or one a curator chose, which may be an /images/ path we host. Null where the part holds'
    + " none and on any other pin, whose place shows its picture; it then shows its object's picture.",
  ),
  image_credit: ImageCredit.nullable().describe(
    'Who took that picture, from the row the picture comes from. Null where there is no picture or no credit.',
  ),
}).describe("Where a reader finds a place: an object's pin, or one of its places'.");
export type ExperienceLocation = z.infer<typeof ExperienceLocation>;

/**
 * A pin as the region's batch sends it (#657). An object's own pin repeats its
 * row in the region's list, so it leaves out what the row says: its name
 * where it is the row's, and its reference and picture where it has none.
 */
export const RegionExperienceLocation = ExperienceLocation.extend({
  name: ExperienceLocation.shape.name.optional(),
  external_ref: ExperienceLocation.shape.external_ref.optional(),
  image_url: ExperienceLocation.shape.image_url.optional(),
  image_credit: ListedImageCredit.nullable().optional(),
}).describe(
  'One pin as the map and the region list read it: what draws, keys and hovers it, and nothing a card alone reads. An'
  + " object's own pin leaves out its name, which is its row's in the region's list, and its reference and its picture"
  + ' with the credit where it has none.',
);
export type RegionExperienceLocation = z.infer<typeof RegionExperienceLocation>;

export const JoinedList = z.strictObject({
  year: z.number().int(),
  with_site: z.boolean().describe('Whether it joined with its site, whose year this then is: Christiansfeld with Moravian Church Settlements in 2015. False on a part a later extension brought: Gracehill in 2024.'),
});
export type JoinedList = z.infer<typeof JoinedList>;

export const FocusBbox = z.tuple([z.number(), z.number(), z.number(), z.number()])
  .describe(
    'The frame a camera fits, [west, south, east, north], measured by `geometry_focus()`.'
    + ' West greater than east means the frame crosses the antimeridian.',
  );
export type FocusBbox = z.infer<typeof FocusBbox>;

export const AnchorPoint = z.tuple([z.number(), z.number()])
  .describe('The centre of the focus frame, [lng, lat]: where the camera goes for a frame that crosses the antimeridian.');
export type AnchorPoint = z.infer<typeof AnchorPoint>;

// Every area the API draws is stored as `geometry(MultiPolygon, 4326)` (a site's
// extent, a region's outline and hull, a division and a part cut from it), and
// what `ST_AsGeoJSON` writes of one is this.
export const MultiPolygon = z.strictObject({
  type: z.literal('MultiPolygon'),
  coordinates: z.array(z.array(z.array(z.array(z.number())))).describe('Polygons, their rings, the rings\' [lng, lat] positions.'),
}).describe('An area on the map, one piece or several, in GeoJSON.');
export type MultiPolygon = z.infer<typeof MultiPolygon>;

// A line the catalogue holds is stored as `geometry(MultiLineString, 4326)` (a bridge's deck, a
// street), and what `ST_AsGeoJSON` writes of one is this.
export const MultiLineString = z.strictObject({
  type: z.literal('MultiLineString'),
  coordinates: z.array(z.array(z.array(z.number()))).describe('Lines and their [lng, lat] positions.'),
}).describe('A line on the map, one piece or several, in GeoJSON.');
export type MultiLineString = z.infer<typeof MultiLineString>;

export const PlaceGround = z.strictObject({
  shape: z.enum(['area', 'line']).describe('An area drawn as its outline, or a line drawn as its line.'),
  pin: AnchorPoint.describe(
    'Where the place stands below `shape_min_zoom`, [lng, lat]: a point on its outline\'s surface, or the point of'
    + ' its line nearest the middle.',
  ),
  extent: FocusBbox.describe('The frame of the outline or line, which a fly-to fits.'),
  shape_min_zoom: z.number().describe(
    'The zoom from which the outline or line is drawn, in quarters: there its largest piece is as long as the pin. A pin below it.',
  ),
  commons: CommonsCredit.optional().describe('The Commons file the outline is from. Absent where it is OpenStreetMap\'s, as nearly every ground is.'),
}).describe(
  'An area or a line that stands on its own outline or line in place of a coordinate (ADR-0218 decision 5):'
  + ' Naqsh-e Jahan Square is its outline from zoom 11, the Øresund Bridge its line, each of the Berlin Modernism'
  + ' Housing Estates its own outline (ADR-0242). The outline or line itself is read for the view (`GroundShape`,'
  + ' ADR-0241).',
);
export type PlaceGround = z.infer<typeof PlaceGround>;

export const GroundShape = z.union([MultiPolygon, MultiLineString]).describe(
  'The outline or the line, from OpenStreetMap (ADR-0059) or a Commons file (`PlaceGround.commons`), without the vertices that move it by less than half a'
  + ' pixel where its frame spans 1,024 pixels, nor less than half a pixel at the zoom it is read for (zoom 18 on'
  + ' a card), cut coarser where that leaves over 800 vertices, and with six decimals.',
);
export type GroundShape = z.infer<typeof GroundShape>;

export const DrawnGround = PlaceGround.extend({
  geometry: GroundShape,
}).describe('A place\'s ground with its outline or line, as one place\'s own read carries it.');
export type DrawnGround = z.infer<typeof DrawnGround>;

export const RegionExperienceLocationsResponse = z.strictObject({
  locationsByExperience: z.record(z.string(), z.array(RegionExperienceLocation))
    .describe('The pins of every object the region list shows, its own and its places\', keyed by the object id.'),
  groundsByExperience: z.record(z.string(), PlaceGround).describe(
    'The ground of each of those pins whose place stands on its own outline or line, keyed by the id of the place'
    + ' the pin is: the object, or one of a serial object\'s places, each drawn as its own (ADR-0242). A place that'
    + ' holds a coordinate has none here. Its outline or line is the region\'s grounds read\'s, for the view'
    + ' (ADR-0241).',
  ),
}).describe("The pins of a region's objects, in one read rather than one per object.");
export type RegionExperienceLocationsResponse = z.infer<typeof RegionExperienceLocationsResponse>;

export const RegionGroundsResponse = z.strictObject({
  shapesByExperience: z.record(z.string(), GroundShape).describe(
    'The outline or line of each pin of the region\'s points read whose place is drawn as its ground at the zoom'
    + ' asked and meets the box, keyed by the id of the place the pin is, as `groundsByExperience` is.',
  ),
}).describe("The outlines and lines of a region's objects in view, from the zoom each is drawn at (ADR-0241).");
export type RegionGroundsResponse = z.infer<typeof RegionGroundsResponse>;

const SourceMembership = z.enum(CHECK_VALUES.experiences.source_membership);
const Gone = z.boolean().describe(
    'Whether the place is gone: it has standing periods and none is open (ADR-0217 decision 5), as its run read it'
    + ' (Nelson\'s Pillar, 1809 to 1966) or a curator judged it lost. A place whose opening day is still ahead is not.',
  );

export const PlacedRegion = ExperienceRegionRef.extend({
  parent_region_id: z.number().int().nullable()
    .describe('The region above it, itself among these unless a curator rejected the place from it. Null at the top of its world view.'),
}).describe('A region a place lies in, with the one above it, so a reader is told of the smallest.');
export type PlacedRegion = z.infer<typeof PlacedRegion>;

const placeKinds = z.array(PlaceKind)
  .describe('Every kind the place is offered in, in display order (#1245). Empty where none is offered to this caller.');

const LeafCount = z.number().int().nullable().describe(
  'The N of a whole\'s "k of N" (ADR-0206): its offered leaves at any depth with a point a reader is shown, each'
  + ' counted once and each a component the World Heritage list names for a site in the whole\'s line; the Struve'
  + ' Geodetic Arc counts 34. A leaf a statement or a curator claims is not counted (ADR-0246 decision 3): Hagia Sophia'
  + ' leaves the Historic Areas of Istanbul at 4. Null on a place with none, a whole whose parts all wait for a curator,'
  + ' or one whose parts are only claimed. A work cast more than once counts its casts (`cast_group`).',
);

const CastGroup = z.boolean().describe(
  'A work cast more than once, a whole whose parts are its casts (ADR-0232 decision 4): Maman stands in Bilbao,'
  + ' Ottawa, London and Minato. Every cast is the work, so a visit to any marks it seen and no count is shown.',
);

export const PlaceShape = z.enum(['point', 'area', 'line', 'none']).describe(
  'What the place is on the ground (ADR-0218): a point a traveller goes to, an area a traveller is inside, a line a'
  + ' traveller is on, or none, a record met at its parts (the Struve Geodetic Arc).',
);
export type PlaceShape = z.infer<typeof PlaceShape>;

export const PlaceFocus = z.strictObject({
  bbox: FocusBbox,
  anchorPoint: AnchorPoint,
}).describe(
  'Where a whole is, measured over the places of it this caller is shown, as a region\'s frame is (#2122):'
  + ' the Struve Geodetic Arc from Hammerfest to the Black Sea. A whole has no coordinate of its own.',
);
export type PlaceFocus = z.infer<typeof PlaceFocus>;

export const ConditionMark = z.strictObject({
  since: EndDay.nullable().describe(
    'Its first day, to its precision: "In ruins since 1943" on St. Nicholas in Hamburg, "Not in worship since 1958" on'
    + ' the Old Synagogue in Kraków. Null where it is not known: "In ruins", "Not in worship".',
  ),
}).describe('A ruin or a span not in worship on the list\'s date, today or a past year (ADR-0267, ADR-0274): the place is'
  + ' open to visit, so its row is not greyed. Its own card says it in its dates line (`time.ruined`, `time.secular`).');
export type ConditionMark = z.infer<typeof ConditionMark>;

/**
 * One object in a region's list: what its row shows, and what the list sorts,
 * filters and badges it by, and the map draws it by. The paragraph, where it
 * is placed and the source's id are its card's, from the place's own read
 * (`ExperienceDetail`), which the card waits for (#657).
 */
export const Experience = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  subtitle: PlaceLine.optional(),
  type: z.string().nullable().describe(
    'The type within the kind, such as `cultural` on a World Heritage site or `cathedral` on a place of worship. Null'
    + ' on a museum, whose kind has no types (ADR-0045).',
  ),
  kind_id: z.number().int().describe("The kind, off the row's membership (#819): what a colour and a group are decided by."),
  image_url: z.string().nullable().optional(),
  image_credit: ListedImageCredit.nullable().optional()
    .describe('Whose photograph this is, beside the picture because a thumbnail in a list is showing it (ADR-0043).'),
  has_picture: z.boolean().optional().describe(
    'Only on a row a list with `cards` sent without its card: the place has a picture. Its `image_url` and'
    + ' `image_credit` are then absent, and so is a `subtitle` the row can wait for, and `GET /cards` gives them (#3718).',
  ),
  image_shape: ImageShape,
  in_danger: z.boolean(),
  danger_since: z.number().int().nullable()
    .describe('The year the site was listed in danger. Null where the listing carries no year.'),
  longitude: z.number().nullable().describe(
    'Where a reader is sent: the place\'s own point, or the nearest of its points to its pin. Null on a whole,'
    + ' which a reader is shown by its places (#2122).',
  ),
  latitude: z.number().nullable(),
  focus: PlaceFocus.optional().describe(
    'Only on a whole a reader is shown a place of: the frame of its places, which a map frames it by while it holds'
    + ' none of them.',
  ),
  kind_name: z.string(),
  kind_priority: z.number().int().describe("The kind's display order, which the list orders by."),
  kinds: z.array(ListedKind)
    .describe('Every kind the place is offered in, in display order (#1245). Empty where none is offered to this caller.'),
  location_count: z.number().int(),
  stood_at: z.strictObject({ longitude: z.number(), latitude: z.number() }).optional().describe(
    'Only in a list read as of a past year, on a place that stood at another site all that year (#2893): where it'
    + ' stood then, which the map draws it at instead of where it stands today. The Arch of Neutrality as of 2005.',
  ),
  cast_group: CastGroup,
  has_parts: z.boolean().describe(
    'A whole shown by its parts, such as a serial site: its visit is read from its parts, which are ticked one by one,'
    + ' so its row shows the state and ticks nothing (#2120).',
  ),
  leaf_count: LeafCount,
  part_of: z.array(z.number().int()).optional().describe(
    'The places it is a part of, whose pins include its own (#3268): the Kotelnicheskaya Embankment Building is in Seven Sisters.'
    + ' A list that holds both reads it under the whole. Absent on a place in none. As of a past year, the places it was a part of then.',
  ),
  // Both only in a list read as of a past year, on a whole that some of its places of today joined later (#3775).
  later_parts: z.array(z.number().int()).optional().describe('As of a past year, the places that joined the whole later: the region\'s pins still'
    + ' hold them under it and the map leaves them out. The Church of Colònia Güell, of 2005, on Works of Antoni Gaudí as of 1995.'),
  later_counted: z.array(z.number().int()).optional().describe('Beside later_parts, the places leaf_count counts today that the whole did not'
    + ' hold yet, which a traveller\'s count leaves out. One of them may hold several of later_parts.'),
  treasure_count: z.number().int().describe('Offered and published links to works.'),
  finds_count: z.number().int()
    .describe('Finds dug up at this place, or taken from it by a confirmed link (#2242), and on view in a museum a reader may be sent to — the length of GET /:id/finds. Zero on a row with neither.'),
  person_known_worldwide: PersonKnownWorldwide.optional(),
  marked_lives: z.array(MarkedLife).optional().describe('Only on a place of a famous person\'s life, whichever of its kinds the row is under: whose, in the marker\'s order.'),
  address: PlaceAddress.optional().describe('Its address, where one is known (ADR-0312). Absent in a list read as of a year it stood at another site.'),
  address_typed: AddressTyped.optional(),
  is_rejected: z.boolean().optional().describe('Only for a curator whose scope reaches the region.'),
  can_curate: z.boolean().optional()
    .describe('Only for a curator or admin: whether they may curate this place itself, by the rule the server applies on every write (#613).'),
  rejection_reason: z.string().nullable().optional(),
  source_membership: SourceMembership,
  gone: Gone,
  missing_since: timestamp,
  is_new: z.boolean().describe(
    'Whether the reader could first see this recently: published, and inside the kind\'s window or this reader\'s own'
    + ' week (#529).',
  ),
  closure: ClosureMark.optional().describe(
    'Only on a place closed today, in every kind or in this row\'s: the row is greyed and still counted (#2649).',
  ),
  season: SeasonMark.optional().describe('Only on a place open in some months of the year (#2649).'),
  ruin: ConditionMark.optional().describe('Only on a place in ruins on the list\'s date (#3135).'),
  secular: ConditionMark.optional().describe('Only on a place not in worship on the list\'s date (#3254): Hagia Sophia as of 1950.'),
}).describe("One object in a region's list.");
export type Experience = z.infer<typeof Experience>;

const madeDate = EndDay.extend({
  until: EndDay.optional().describe('The last date, only where the source dates the work to a range: the Last Supper, 1494 to 1498.'),
}).describe('When the work was made, as precisely as its source states it (#2651): one date, or the first date of a range'
  + ' and its last (#3354). A range says neither how long the making took nor how sure the date is.');
type MadeDateShape = typeof madeDate;
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface, not an alias, so the declarations of answers that hold many cards name it and stay under what the compiler serialises
export interface MadeDateSchema extends MadeDateShape {}
/**
 * When a work was made, to the precision its source states (`treasures.made_*`, #2651, ADR-0306): the 16th century,
 * about 100 BC, or a range, 1494 to 1498.
 */
export const MadeDate: MadeDateSchema = madeDate;

export const NoLongerMark = z.strictObject({
  cause: z.enum(['place', 'kind', 'delisted']).describe(
    'What ended: the place itself no longer stands (Nelson\'s Pillar), its standing in this kind ended while the place'
    + ' stands (the Rodin Gallery as an art museum), or the list kept outside the catalogue struck it off (Liverpool on'
    + ' the World Heritage List). The place\'s end wins over the kind\'s, and either over a delisting.',
  ),
  ending: z.enum([...PLACE_ENDINGS, ...LISTING_ENDINGS]).nullable().describe(
    'How it stopped standing, where its source says. On a delisting from a list kept outside the catalogue'
    + ' (`kept_outside`), whether the list struck it off (`delisted`) or gave it under another entry (`dropped`:'
    + ' Château de Chambord, inside the Loire Valley since 2000, #2838); on any other kind a delisting is `dropped`,'
    + ' the record\'s removal, with no other entry behind it.',
  ),
  until: EndDay.nullable().describe('When it ended, to its precision; null where that is not known.'),
  tickable: z.boolean().describe(
    'Whether a visit can be recorded: the place stood on a day since 1900 (ADR-0225 decision 44), which Old St.'
    + ' Peter\'s Basilica, demolished in 1505, did not. A membership\'s own end stops none (ADR-0225 decision 42).',
  ),
  kept_outside: z.boolean().describe(
    'Whether the kind\'s list is kept outside the catalogue (World Heritage): its section is headed "No longer listed",'
    + ' and "No longer there" otherwise.',
  ),
}).describe("What ended for a place in its kind's section (ADR-0217 decision 7, #2649).");
export type NoLongerMark = z.infer<typeof NoLongerMark>;

export const NoLongerExperience = Experience.extend({
  no_longer: NoLongerMark,
}).describe(
  "One place in a kind's section at the end of a region's list: the row's kind is the section's, and `kinds` names"
  + ' every kind the place is offered in.',
);
export type NoLongerExperience = z.infer<typeof NoLongerExperience>;

export const ExperiencesByRegionResponse = z.strictObject({
  region: z.strictObject({ id: z.number().int(), name: z.string(), world_view_name: z.string() }),
  experiences: z.array(Experience),
  total: z.number().int().describe("How many places the list holds, of the kind asked for where one is: what stands and is listed today, never a section's."),
  noLonger: z.array(NoLongerExperience).describe(
    "The places of each kind's section (ADR-0217 decision 7): what no longer stands in the region, and what a list kept"
    + ' outside the catalogue no longer names, one row per kind, by kind and then name. Empty for almost every region.',
  ),
  crowdedOut: z.array(z.strictObject({
    kindId: z.number().int(),
    type: z.string().nullable(),
    count: z.number().int(),
  })).describe(
    'How many places each kind and type crowds out of this list (ADR-0172): ten places of the type that count above'
    + ' each lie within 10 km of it (the better known, and any a curator keeps in the list), or a curator keeps it in'
    + ' the shadow (ADR-0180). They are read on their own, ranked, from the region\'s tail; empty where none is.',
  ),
  portraits: z.record(z.string(), ListedPersonPortrait).optional().describe(
    'The portraits of the people the rows name in `marked_lives`, by the person\'s Wikidata item (ADR-0313): each once, whatever'
    + ' the number of their places in the list. A person without one has no key, and where nobody has one the field is absent.',
  ),
  limit: z.number().int(),
  offset: z.number().int(),
  worksTotal: z.number().int().optional()
    .describe('How many works the places of the region show today; only where the whole list is asked for from its start.'),
  curatesRegion: z.boolean().optional()
    .describe('Only for a curator or admin: whether their scope reaches this region, which its own actions (add a place, put a refused one back) need (#613).'),
}).describe("A page of a region's objects.");
export type ExperiencesByRegionResponse = z.infer<typeof ExperiencesByRegionResponse>;

export const NotYetExperience = Experience.extend({
  not_yet: z.strictObject({
    from: EndDay.describe('When the list first named it after the year read, to its precision: Machu Picchu, 1983.'),
    extension: z.boolean().describe('The list named the site by the year read, and `from` is when its parts in this region joined (#2662).'),
  }),
}).describe("One place in a kind's section of what a list kept outside the catalogue had not listed yet in the year read"
  + ' (ADR-0217 decision 7): it stood then, and was listed later, or its parts in this region were.');
export type NotYetExperience = z.infer<typeof NotYetExperience>;

export const PastRegionListResponse = ExperiencesByRegionResponse.extend({
  experiences: z.array(Experience).describe('The places that stood and were listed in the year read (ADR-0217 decision 6).'),
  total: z.number().int().describe('How many places the list holds in the year read, never a section\'s.'),
  noLonger: z.array(NoLongerExperience).describe(
    "Each kind's section as of the year read: what had stopped standing before it (the Cathedral of Christ the"
    + ' Saviour as of 1980), and what a list kept outside the catalogue had struck off by then (Liverpool as of 2023).',
  ),
  notYet: z.array(NotYetExperience).describe(
    "Each kind's section of what a list kept outside the catalogue listed only after the year read, by kind and then"
    + ' name: Machu Picchu under Peru\'s World Heritage Sites as of 1980.',
  ),
  crowdedOut: ExperiencesByRegionResponse.shape.crowdedOut.describe(
    'How many places each kind and type crowds out of this list today (ADR-0172): the tail is read as of today.',
  ),
}).describe("A page of a region's objects as they stood and were listed in a past year, read by the traveller alone.");
export type PastRegionListResponse = z.infer<typeof PastRegionListResponse>;

export const RegionTailResponse = z.strictObject({
  experiences: z.array(Experience),
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
}).describe(
  'A page of the places a crowded city crowds out of a region\'s list (ADR-0172), the best known first within each kind'
  + ', across its types, each row under the kind it is crowded out of.',
);
export type RegionTailResponse = z.infer<typeof RegionTailResponse>;

export const RegionTailCountsResponse = z.strictObject({
  counts: ExperiencesByRegionResponse.shape.crowdedOut,
  ids: z.array(z.number().int()).describe('The distinct shadowed places meeting this view, for filtering loaded tail rows.'),
}).describe('Shadowed places in a map view, counted by kind and type without loading their cards.');
export type RegionTailCountsResponse = z.infer<typeof RegionTailCountsResponse>;

/** The day a period starts on, and whether the place opened then. */
const StartDay = EndDay.extend({
  opening: z.boolean().describe('Whether the start is stated as an opening (#3355): The Shard opened on 5 July 2012, and'
    + ' Galleria Borghese in 1902. False on a start before 1700 or known to a decade or coarser. In a kind every start reads as an'
    + ' opening, whatever this says.'),
});

const ReadPeriod = z.strictObject({
  from: StartDay.nullable().describe('When it began, to its precision; null where that is not known.'),
  ended: z.boolean(),
  until: EndDay.nullable().describe('When it ended; null on an open period and on one that ended on a day not known.'),
  ending: z.enum(PLACE_ENDINGS).nullable().describe('How a standing period ended, where its source says.'),
});

/** A use as a card writes it (#3133): its period, and what the place was used as where a source or a curator named it. */
const UsePeriod = ReadPeriod.extend({
  what: z.string().nullable().describe('What the place was used as: a type of a kind it is in (`mosque`, `@tyr/shared/placeTypes`). Null on the end of a use no source names.'),
  useClass: z.string().nullable().describe('The Wikidata class of that use (`Q33506`), where it was read from one; null on a use a curator named by hand.'),
});

export const PlaceTime = z.strictObject({
  stood: z.array(ReadPeriod).describe('The periods the place itself stood, in time order (ADR-0217 decision 5).'),
  sited: z.array(z.strictObject({ period: ReadPeriod, at: z.strictObject({ longitude: z.number(), latitude: z.number() }) })).describe('The sites it stood at before today\'s, each with its days, in time order (#2893): the Arch of Neutrality in central Ashgabat until 2010.'),
  used: z.array(UsePeriod).describe('What it was used as and when, in time order (#3133): Hagia Sophia a mosque from 1453 until 1931 and since 2020; Göbekli Tepe in use until about 7000 BC.'),
  founded: StartDay.nullable().describe(
    'When the institution the place is was founded, or opened where that is what is stated (`opening`), wherever it stood'
    + ' then (#3105): the Gemäldegalerie in 1830, in the Altes Museum. Null where the place is no institution, or its founding is not known.',
  ),
  ruined: z.array(ReadPeriod).describe('When it stood in ruins, in time order, a condition and never an end (#3135): the Kaiser-Wilhelm-Gedächtniskirche since 1943.'),
  secular: z.array(ReadPeriod).describe('When a place of worship was not in worship, in time order, a condition and never an end (#3254): Hagia Sophia from 1935 until 2020.'),
  kinds: z.array(z.strictObject({ kind_id: z.number().int(), periods: z.array(ReadPeriod) })).describe(
    'Per kind the place is offered in, the periods its standing in that kind holds: Frick Madison, an art museum from'
    + ' 2021 until 3 March 2024. Only kinds with such periods.',
  ),
}).describe("A place's dates as its card's dates line writes them (#2649). Every list empty where it holds no period.");
export type PlaceTime = z.infer<typeof PlaceTime>;

// The keys the region feed leaves out to stay light, which the object's own
// read serves for the card of the object and of one of its places (#1271, #657).
export const ExperienceLocationDetail = ExperienceLocation.extend({
  curated_fields: z.array(z.string()).describe(
    'The fields a curator has claimed on the place, such as `name` and `location`, so a row can say it is corrected.',
  ),
  wikipedia_url: z.string().nullable().describe(
    "A part's own Wikipedia article (English, else the one in another language the chooser keeps, #1964), read off its Wikidata item (#1963). Never the whole's. Null where the"
    + ' part holds none and on any other pin.',
  ),
  website: z.string().nullable().describe(
    "A part's own official website, read off its Wikidata item (#3650). Never the whole's, which its own read gives."
    + ' Null where the part holds none and on any other pin.',
  ),
  websites: Websites.optional(),
  region_path: z.string().nullable().describe(
    'The leaf region the place lies in, with its ancestors, in the world view of the region asked about, such as'
    + ' `Europe > France > Paris`. The card shows it for a place outside that region. Null where no region was asked'
    + ' about, or the place lies in no region of its world view.',
  ),
  description: z.string().nullable().describe(
    "A part's short description, its subtitle: a World Heritage component's Wikidata description (#1270). Null on"
    + ' any other pin.',
  ),
  wikidata_item: z.string().nullable().describe(
    'The Wikidata item a component is, where one is known (#1269), such as `Q3477679`; its card links to it (#1271).',
  ),
  old_meridian: OldMeridian.optional(),
  is_part: z.boolean().describe("Whether the pin is a part's, which shows its own picture and description."),
  unread: z.boolean().describe(
    'Whether the pin is a part a reader is not shown yet, on the read of a curator in scope (ADR-0025): its card says'
    + ' it waits for review. Always false on a reader\'s read.',
  ),
  refused: z.boolean().describe(
    'Whether that unread part is one a curator turned down (#859): publishing does not show it, asking about it again'
    + " does first. Always false on a reader's read.",
  ),
  joined_list: JoinedList.nullable().describe(
    "When a World Heritage site's part joined the List, off its line of UNESCO's list in this site (#3560). Null where it"
    + ' holds no such line, where the line or the site is no longer listed, where the year is not known, and on any other pin.',
  ),
  time: PlaceTime.optional().describe("A part's dates, as its card's dates line writes them. Absent where it holds none, and on any other pin."),
  kind_ids: z.array(z.number().int()).optional().describe('Beside `time`: the kinds the part is offered in, which its dates line is worded by.'),
}).describe("One pin as its object's own read serves it.");
export type ExperienceLocationDetail = z.infer<typeof ExperienceLocationDetail>;

export const ExperienceLocationsResponse = z.strictObject({
  experienceId: z.number().int(),
  experienceName: z.string(),
  locations: z.array(ExperienceLocationDetail).describe(
    "The object's own pin and its places' pins, in the list's order of references, then by name.",
  ),
  totalLocations: z.number().int(),
  regionId: z.number().int().nullable().describe('The region `in_region` was asked about, or null where none was named.'),
  ground: DrawnGround.optional().describe(
    'The outline or line the object stands on in place of a coordinate, where it does: a crowded-out place\'s card'
    + ' is read here rather than in its region\'s batch.',
  ),
  partGrounds: z.record(z.string(), DrawnGround).optional().describe(
    'The outline of each of the object\'s places that stands on its own ground (ADR-0242), keyed by the id of the'
    + ' place, as `groundsByExperience` is: a serial site\'s parts, each drawn as itself on a crowded-out card.',
  ),
}).describe("Where a reader finds an object: its pin and its places'.");
export type ExperienceLocationsResponse = z.infer<typeof ExperienceLocationsResponse>;

export const ExperienceDetail = z.strictObject({
  id: z.number().int(),
  source_id: z.number().int().describe('The source that brought the row, beside the kind it is shown under.'),
  external_id: z.string(),
  name: z.string(),
  name_local: z.record(z.string(), z.string()).nullable(),
  subtitle: z.string().nullable(),
  description: z.string().nullable(),
  description_source: DescriptionSource,
  description_adapted: DescriptionAdapted,
  type: z.string().nullable(),
  leaf_region_names: z.array(z.string()).nullable().describe(
    'The base-layer leaf regions the place is placed in, by name: what a curator\'s place line and the search hint'
    + ' say of where it is, "Hovedstaden, Skåne" for the Øresund Bridge (ADR-0232 decision 5). Null where it is placed in none.',
  ),
  article_name: z.string().nullable().describe('The title of its English Wikipedia article, its disambiguating bracket left out: a name a curator may choose, never the shown one by itself (#3476). Null where it links none.'),
  image_url: z.string().nullable(),
  image_credit: ImageCredit.nullable()
    .describe("Whose photograph the picture is, off the place's metadata, as every list sends it beside `image_url`."),
  metadata: z.record(z.string(), z.unknown()).nullable()
    .describe("The source's metadata, as an open record until #574 settles its model."),
  websites: Websites.optional(),
  inscription_typed: InscriptionTyped.optional(),
  address: PlaceAddress.optional().describe('Its address, where one is known (ADR-0312): most often on a famous person\'s place.'),
  address_typed: AddressTyped.optional(),
  date_inscribed: z.string().nullable()
    .describe('The year UNESCO inscribed the site, off its World Heritage membership: null for a site no membership holds, one a curator judged former (delisted), or one refused (#2068).'),
  joined_list: JoinedList.nullable().describe(
    'When a part of a World Heritage site joined the List, off its line of UNESCO\'s list in the site `part_of` names'
    + ' (#3560). Null where it holds no such line there, on a line or a site no longer listed, and where the year is not known.',
  ),
  commemorates: z.array(CommemoratedSubject.extend({
    portrait: PersonPortrait.optional().describe('Beside `acts`: the person\'s portrait. Absent where they have none.'),
    portrait_choice: PortraitChoice.optional().describe(
      'Beside `acts`, and only to a curator whose scope reaches the place: that a curator chose the portrait, or that there is none.',
    ),
  })).describe(
    'Whom or what the place commemorates, off its subject line (#2144, #2650): the Lincoln Memorial names Abraham'
    + ' Lincoln. Empty where the runs of Public art and Monuments & memorials name nobody.',
  ),
  depicts: z.array(CommemoratedSubject).describe(
    'The people and figures a work depicts, off its subject line (#2404, #2436, #2650): Christ the Redeemer names Jesus'
    + ' Christ, the Republic Monument its five founders. Nobody the place commemorates is named again. A curator\'s list'
    + ' where they corrected it (#2421). Empty where the reading names none, and where the curator said it shows no'
    + ' named figure.',
  ),
  makers: z.array(PlaceMaker).describe(
    'Who made the place and in what role, in the list\'s order (#2651): the Arc de Triomphe names four architects, the'
    + ' Lincoln Memorial Daniel Chester French as its maker and Henry Bacon as its architect. Empty where none is named.',
  ),
  created_at: timestamp,
  updated_at: timestamp,
  source_membership: SourceMembership,
  gone: Gone,
  missing_since: timestamp,
  longitude: z.number().nullable().describe(
    'Where a reader is sent: the place\'s own point, or the nearest of its points to its pin. Null on a whole,'
    + ' which a reader is shown by its places (#2122).',
  ),
  latitude: z.number().nullable(),
  focus: PlaceFocus.optional().describe(
    'Only on a whole a reader is shown a place of: the frame of its places, which a map frames it by while it holds'
    + ' none of them.',
  ),
  shape: PlaceShape,
  pin: AnchorPoint.nullable().describe(
    'Where the place is for a marker, a distance and a fly-to, [lng, lat] (ADR-0218 decision 5): its coordinate, else a'
    + ' point on its own outline or line, the Øresund Bridge pinned on its deck mid-strait. Null on a record of shape'
    + ' none.',
  ),
  extent: FocusBbox.nullable().describe(
    'The frame of the outline or line an area or a line stands on in place of a coordinate; null on every other place.',
  ),
  shape_min_zoom: z.number().nullable().describe(
    'The zoom from which that outline or line is drawn, in quarters of a zoom, and a pin below it. Null on every other place.',
  ),
  shape_by: z.enum(['kinds', 'parts', 'line', 'outline', 'curator', 'components', 'casts']).describe(
    'What set the shape (ADR-0218 decision 3, ADR-0255): `kinds`, the rule of the place\'s kinds for its type (a square is'
    + ' an area); `parts`, where its parts lie; `line`, a line of its own on a place with parts (the Canal du Midi and its'
    + ' sections); `outline`, an outline of its own of 1 ha or more (ADR-0239: the Palaces and Parks of'
    + ' Potsdam); `curator`, a curator\'s choice, which stands over every run; `components`, a World Heritage site with'
    + ' components, which is shown by its parts whatever a curator chooses; `casts`, a work cast more than once'
    + ' (ADR-0232 decision 4), which is shown by its casts whatever a curator chooses.',
  ),
  holds_line: z.boolean().describe('Whether the place holds a line, such as a bridge\'s deck.'),
  boundary_geojson: MultiPolygon.nullable().describe("The place's outline, simplified past 5,000 vertices (ADR-0059). `outline` says whose it is."),
  ...OutlineFacts.shape,
  kind_id: z.number().int(),
  kind_name: z.string(),
  kind_priority: z.number().int(),
  kinds: placeKinds,
  source_name: z.string(),
  source_description: z.string().nullable(),
  regions: z.array(PlacedRegion)
    .describe('The regions whose own lists hold the object, at every level, in the world views the caller may see.'),
  part_of: z.strictObject({
    id: z.number().int(),
    name: z.string(),
    places: z.number().int().nullable().describe(
      'How many of the whole\'s places a reader is shown, the N of its own count (#3073), while a reader may be sent to'
      + ' the whole; null where none may be (#2118).',
    ),
    listed: z.boolean().describe(
      'Whether the whole reads a "k of N" over the places its list names, as a World Heritage serial site does, so the'
      + ' line counts them (#2125, #3073). A whole a Wikidata statement or a curator makes, as the marketplace of Bremen'
      + ' with its Roland, is named without a count.',
    ),
    kind_id: z.number().int().nullable().describe('The kind the whole is shown under, null where it is shown under none.'),
    regions: z.array(ExperienceRegionRef).describe('The regions a link to the whole is built from (ADR-0042).'),
  }).nullable()
    .describe('The site this place is a part of (ADR-0100): the Temple of Karnak of Ancient Thebes. A part with no kind of its own is shown under its whole\'s kind.'),
  has_own_pin: z.boolean().describe(
    'Whether the place has a pin of its own (ADR-0218 decision 5). On a whole, a tick on that pin is a visit on the'
    + ' whole itself, as on an area its parts made, so its card offers no separate "visited, not sure which part"'
    + ' (#2120). A serial site shown by its parts has none.',
  ),
  leaf_count: LeafCount,
  cast_group: CastGroup,
  cast_museums: z.array(LinkedPlace).optional()
    .describe('The museums that hold a cast of the work as a work of theirs, which have no pin of their own for it (ADR-0355). Absent where none does.'),
  lies_within: z.array(z.strictObject({
    id: z.number().int(),
    name: z.string(),
    square: z.boolean().describe('Whether it is a square, which a traveller stands on rather than is within.'),
    basis: z.enum(['point', 'outline', 'line']).describe(
      'How the place lies in it: its pin, its own outline or its own line inside the other\'s outline.',
    ),
    kind_id: z.number().int().nullable().describe('The kind it is shown under, null where it is shown under none.'),
    regions: z.array(ExperienceRegionRef).describe('The regions a link to it is built from (ADR-0042).'),
    may_refuse: z.boolean().describe(
      'Whether the caller may say the place is not within it (POST /api/experiences/{id}/lies-within/{outerId}/refuse):'
      + ' a curator whose scope reaches both places, or an admin (#2842). False for everyone else.',
    ),
  })).describe(
    'The places this one lies within, derived from geometry, the smallest first (#2125): the Alexander Column stands'
    + ' on Palace Square, in the Historic Centre of Saint Petersburg. Only places a reader is shown.',
  ),
  holds_within: z.array(z.strictObject({
    id: z.number().int(),
    name: z.string(),
    kind_id: z.number().int().nullable().describe('The kind it is shown under, null where it is shown under none.'),
    regions: z.array(ExperienceRegionRef).describe('The regions a link to it is built from (ADR-0042).'),
  })).describe(
    'The places that lie within this one, by name (#2125): Palace Square holds the Alexander Column. None of them is'
    + ' counted in a "k of N". Only places a reader is shown.',
  ),
  replaced_by: z.array(ReplacementPlace).describe(
    'The places that stand where this one stood, by name (#3022): the Spire of Dublin where Nelson\'s Pillar stood. A'
    + ' visit to one is none to the other. Only places a reader is shown.',
  ),
  replaces: z.array(ReplacementPlace).describe(
    'The places that stood where this one stands, by name (#3022): Nelson\'s Pillar, 1809 until 1966, for the Spire of'
    + ' Dublin. Only places a reader is shown.',
  ),
  square: z.boolean().describe('Whether the place is a square by one of its kinds, so what lies within it stands on it.'),
  time: PlaceTime,
  closure: ClosureMark.nullable().describe('The closure in force today for every kind the place is in, or null.'),
  season: SeasonMark.nullable().describe('Its season, or null where it is open all year or no curator confirmed one.'),
  part_closures: z.array(PartClosure).describe('The closures in force today of its named parts, by the part. Not in a list\'s rows.'),
  part_seasons: z.array(PartSeason).describe('The seasons of its named parts, by the part. Not in a list\'s rows.'),
}).describe('One object, as its own page reads it.');
export type ExperienceDetail = z.infer<typeof ExperienceDetail>;

export const ExperienceSearchResult = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  description_source: DescriptionSource,
  description_adapted: DescriptionAdapted,
  type: z.string().nullable(),
  kind_id: z.number().int(),
  kind_name: z.string(),
  kind_priority: z.number().int(),
  kinds: placeKinds,
  leaf_region_names: z.array(z.string()).nullable().describe(
    'The base-layer leaf regions the place is placed in, by name: what a curator\'s place line and the search hint'
    + ' say of where it is, "Hovedstaden, Skåne" for the Øresund Bridge (ADR-0232 decision 5). Null where it is placed in none.',
  ),
  image_url: z.string().nullable(),
  image_credit: ImageCredit.nullable(),
  source_membership: SourceMembership,
  gone: Gone,
  missing_since: timestamp,
  longitude: z.number().nullable().describe(
    'Where a reader is sent: the place\'s own point, or the nearest of its points to its pin. Null on a whole,'
    + ' which a reader is shown by its places (#2122).',
  ),
  latitude: z.number().nullable(),
  focus: PlaceFocus.optional().describe(
    'Only on a whole a reader is shown a place of: the frame of its places, which a map frames it by while it holds'
    + ' none of them.',
  ),
  relevance: z.number(),
  also_called: z.string().nullable().describe('The title of its English Wikipedia article, only where that name answered the query and the shown one did not: "Sagrada Família" for the Basilica and Expiatory Church of the Holy Family (#3476).'),
  bears_name: z.boolean().describe('Whether its name, or the title of its article, is the query itself but for case, accents and punctuation'),
  in_tail: z.boolean().describe(
    'Whether a crowded city crowds the place out of every list it is in (ADR-0172): ten better-known places of its kind'
    + ' and type lie within 10 km, or a curator who weighed them keeps it in the shadow (ADR-0180). It is opened from'
    + ' its region\'s tail, never from the list itself.',
  ),
  no_longer: NoLongerMark.extend({ kind_id: z.number().int(), kind_name: z.string() }).nullable().describe(
    "Where the place is found only in a kind's section (ADR-0217 decision 7): which kind's, and what ended, as the"
    + ' section marks it. Nelson\'s Pillar is found under Dublin\'s Monuments & memorials, "Destroyed in 1966". Null on'
    + ' a place today\'s lists hold.',
  ),
  regions: z.array(ExperienceRegionRef).describe(
    'The regions whose own lists hold the object, most specific first. Empty where nothing published places it, and'
    + ' then the answer is not a link.',
  ),
}).describe('One answer of the catalogue search.');
export type ExperienceSearchResult = z.infer<typeof ExperienceSearchResult>;

export const ExperienceSearch = z.strictObject({
  query: z.string(),
  results: z.array(ExperienceSearchResult),
  total: z.number().int(),
}).describe('What the catalogue search found for a name.');
export type ExperienceSearch = z.infer<typeof ExperienceSearch>;

export const ExperienceKind = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  display_priority: z.number().int(),
  experience_count: z.string().describe('How many places the kind offers. A string: PostgreSQL counts in bigint.'),
}).describe('A kind of place a traveller browses by (ADR-0045).');
export type ExperienceKind = z.infer<typeof ExperienceKind>;

export const ExperienceKinds = z.array(ExperienceKind).describe('The kinds a source fills today, in display order.');
export type ExperienceKinds = z.infer<typeof ExperienceKinds>;

export const ExperienceTreasure = z.strictObject({
  id: z.number().int(),
  external_id: z.string(),
  name: z.string(),
  treasure_type: z.string(),
  artists: z.array(z.string()).describe('Every maker the source names (#720).'),
  attributed_artists: AttributedArtists,
  artists_curated: z.boolean().describe('Whether a curator has vouched for the order the makers are stored in (ADR-0040).'),
  curated_fields: z.array(z.string()).describe('The columns a curator has claimed on the work, and `copy_image_url` for the picture of this museum\'s own copy of a print.'),
  venue_count: z.number().int().describe('How many museums hang this work (ADR-0025 decision 2).'),
  venues: z.array(WorkVenue).nullable()
    .describe('Those museums, named, for a caller who may correct the work. Null for a reader.'),
  made: MadeDate.nullable(),
  image_url: z.string().nullable(),
  image_credit: ImageCredit.nullable(),
  image_shape: ImageShape,
  pictured_copy: PicturedCopy.optional(),
  shared_picture: SharedPicture.optional(),
  is_iconic: z.boolean(),
  found_at: z.strictObject({ qid: z.string(), label: z.string() }).nullable()
    .describe('Where the object was dug up, for the kind whose works are finds (ADR-0058).'),
  found_at_site: LinkedPlace.nullable()
    .describe('The site row that spot names, where the catalogue holds one a reader may open (#894).'),
  from_site: LinkedPlace.nullable()
    .describe('The site a curator confirmed the work comes from, where its item names no place of discovery (#2242).'),
  other_casts: OtherCasts.optional(),
  sitelinks_count: z.number().int(),
  kind_ids: z.array(z.number().int())
    .describe('The kinds that hold the work here, by the memberships that place it, in display order (#1263).'
      + ' Empty where no offered membership places it: the work is the place\'s, whichever kind is chosen.'),
  wikipedia_url: WorkArticle,
  tickable: z.boolean().describe(
    'Whether the caller may mark it seen: not a work a curator\'s list shows before it is published, nor one that'
    + ' left before 1900 (ADR-0225 decision 44). The Mona Lisa waiting for a curator offers no tick.',
  ),
}).describe('A work inside an object: an artwork, an artifact.');
export type ExperienceTreasure = z.infer<typeof ExperienceTreasure>;

export const WorkLeft = z.strictObject({
  ending: z.enum(LINK_ENDINGS).nullable().describe(
    'How the work left, where its source says: moved to another place, stolen, lost (where it went is not known), or destroyed.',
  ),
  until: EndDay.nullable().describe('When it left, to its precision.'),
  tickable: z.boolean().describe(
    'Whether seeing it here can be recorded: not where it left before 1900 (ADR-0225 decision 44).',
  ),
}).describe('When and how a work left the place (#2622).');
export type WorkLeft = z.infer<typeof WorkLeft>;

export const NoLongerWork = ExperienceTreasure.extend({
  left: WorkLeft,
}).describe('A work that was at the place and left on a stated day (#2622).');
export type NoLongerWork = z.infer<typeof NoLongerWork>;

export const ExperienceTreasuresResponse = z.strictObject({
  experienceId: z.number().int(),
  treasures: z.array(ExperienceTreasure).describe('What is here today.'),
  total: z.number().int().describe('How many works are here today, never the ones that left.'),
  noLonger: z.array(NoLongerWork).describe(
    'The works that left on a stated day, for the section at the end of the list (#2622): The Concert, stolen from'
    + ' the Isabella Stewart Gardner Museum in 1990. A work its source merely stopped placing is in neither list.',
  ),
}).describe('The works an object holds.');
export type ExperienceTreasuresResponse = z.infer<typeof ExperienceTreasuresResponse>;

export const SiteFind = z.strictObject({
  id: z.number().int(),
  external_id: z.string(),
  name: z.string(),
  treasure_type: z.string(),
  made: MadeDate.nullable(),
  image_url: z.string().nullable(),
  image_credit: ImageCredit.nullable(),
  image_shape: ImageShape,
  is_iconic: z.boolean(),
  sitelinks_count: z.number().int(),
  shown_at: z.array(LinkedPlace).describe('One entry per building, never empty: a find nobody can go and see is not listed.'),
  relation: z.enum(['dug_up', 'from_site'])
    .describe('Dug up here, by the find\'s own place of discovery (#894), or from this site, by a link a curator confirmed (#2242).'),
}).describe('One find of a site: dug up there, or taken from it (#894, #2242).');
export type SiteFind = z.infer<typeof SiteFind>;

export const SiteFindsResponse = z.strictObject({
  experienceId: z.number().int(),
  finds: z.array(SiteFind),
  total: z.number().int(),
}).describe('The finds dug up at a site, and where they are shown.');
export type SiteFindsResponse = z.infer<typeof SiteFindsResponse>;

export const RegionExperienceCount = z.strictObject({
  region_id: z.number().int(),
  region_name: z.string(),
  region_color: z.string().nullable(),
  has_subregions: z.boolean(),
  kind_counts: z.record(z.string(), z.number().int()).describe('How many places each kind counts here, keyed by kind id.'),
}).describe("A region's counts per kind.");
export type RegionExperienceCount = z.infer<typeof RegionExperienceCount>;

export const RegionExperienceCounts = z.array(RegionExperienceCount);
export type RegionExperienceCounts = z.infer<typeof RegionExperienceCounts>;

export const NewBadgesSeen = z.strictObject({
  recorded: z.array(z.number().int()).describe('The objects whose first impression this call recorded. Only the first is kept.'),
}).describe('Which New chips were recorded as shown.');
export type NewBadgesSeen = z.infer<typeof NewBadgesSeen>;
