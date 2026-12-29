/**
 * What the regions client's calls answer (ADR-0066): the success bodies of the
 * endpoints `frontend/src/api/regions.ts` calls, declared once. That is the
 * regions of a world view (its tree, one branch, a region's ancestors, a
 * search), a region created or edited, a region's members and the edits to
 * them, and the outlines the editor draws.
 *
 * Each exported schema is the type of the same name in the web's generated client, and
 * the handler sends its body through `respond()`, which holds it to the schema.
 * Imports are held to the list in the header of `curation.ts` beside this file,
 * which also says why.
 */

import { z } from 'zod/v4';
import { AnchorPoint, FocusBbox, MultiPolygon } from './experiences.js';

/** One end of a region's period, to the precision it was given: a year, and a month and a day where known. */
export const RegionPeriodEnd = z.strictObject({
  year: z.number().int(),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
});
export type RegionPeriodEnd = z.infer<typeof RegionPeriodEnd>;

export const Region = z.strictObject({
  id: z.number().int(),
  worldViewId: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  parentRegionId: z.number().int().nullable(),
  color: z.string().nullable(),
  isCustomBoundary: z.boolean().describe('Its outline was drawn by hand rather than made of its members.'),
  usesHull: z.boolean().describe('Drawn as the hull around its members, as for an archipelago.'),
  focusBbox: FocusBbox.nullable().describe('Null while the region has neither a geometry nor a hull. A region drawn as a hull keeps its frame while its geometry waits to be recomputed.'),
  landBbox: FocusBbox.optional().describe('The box of its main land, where that is most of the land and stands much closer than the whole: a map opens a traveller\'s region on it. Absent where the whole is the frame.'),
  anchorPoint: AnchorPoint.nullable(),
  hasSubregions: z.boolean(),
  hasHullChildren: z.boolean().describe('At least one of its subregions is drawn as a hull.'),
  tickable: z.boolean().describe(
    'A traveller may mark it visited: it holds a division, itself or through a region under it, or an outline (ADR-0219 decision 3).',
  ),
  sourceUrl: z.string().nullable().describe('The page the region was imported from, where it was imported.'),
  regionMapUrl: z.string().nullable().describe('The map image that import read, where it read one.'),
  period: z.strictObject({
    from: RegionPeriodEnd.nullable().describe('When it began; null where no beginning is said.'),
    until: RegionPeriodEnd.nullable().describe('When it ended; null on a region that exists today.'),
  }).describe('When the region existed. A dated trip outside it is refused.'),
  closed: z.boolean().describe(
    'Closed as an entity, replaced by a change of country or power: kept with its visits, drawn on no map of today and counted nowhere.',
  ),
  closingRecordedAt: z.iso.datetime({ offset: true }).nullable()
    .describe('When the closing was recorded in the editor; null on an open region.'),
}).describe('A region of a world view: a named grouping of divisions, or of other regions.');
export type Region = z.infer<typeof Region>;

export const Regions = z.array(Region).describe('Regions, by name; or a region\'s ancestors, from the root to the region itself.');
export type Regions = z.infer<typeof Regions>;

export const Subregions = z.array(Region.extend({
  nameSpot: z.strictObject({
    point: AnchorPoint,
    size: z.number().int().describe('The size of the letters, spread as they are and inside the land, in Web Mercator metres.'),
    spacing: z.number().describe('How far apart the letters stand, beside their size.'),
    rows: z.array(z.strictObject({
      text: z.string(),
      line: z.array(AnchorPoint).describe('What the row runs along, from its first letter to its last: a parallel, or an arc where the land is long and slants or bends.'),
    })).describe('The name in the rows it is set in, one to three, the uppermost first.'),
    room: z.tuple([z.number().int(), z.number().int()])
      .describe('How far the whole name may move off its place with its middle line inside the land (a letter may reach over the border), across the line it runs along: towards the tops of its letters and towards their feet, in Web Mercator metres.'),
  }).nullable().describe('Where the region\'s name is written on a map: inside its largest land, as an atlas sets it. Null while it has no outline, or where the land is too narrow to write on.'),
}).describe('A region, with where its name goes on a map.')).describe('The regions directly under one, by name.');
export type Subregions = z.infer<typeof Subregions>;

export const RegionSearchResult = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  parentRegionId: z.number().int().nullable(),
  description: z.string().nullable(),
  color: z.string().nullable(),
  usesHull: z.boolean(),
  focusBbox: FocusBbox.nullable(),
  landBbox: FocusBbox.optional().describe('As a region\'s own `landBbox`.'),
  anchorPoint: AnchorPoint.nullable(),
  hasSubregions: z.boolean(),
  path: z.string().describe('The region\'s place in the tree, root first: `Europe > Western Europe > France`.'),
  relevance_score: z.number().int().describe('How well it matched; the results come sorted by it, best first.'),
}).describe('A region found by name.');
export type RegionSearchResult = z.infer<typeof RegionSearchResult>;

export const RegionSearchResults = z.array(RegionSearchResult).describe('The best matches, at most as many as asked for.');
export type RegionSearchResults = z.infer<typeof RegionSearchResults>;

export const RegionMemberType = z.enum(['division', 'subregion'])
  .describe('What a member of a region is: a GADM division, or one of its own subregions.');
export type RegionMemberType = z.infer<typeof RegionMemberType>;

export const RegionMember = z.strictObject({
  id: z.number().int().describe('The division\'s id, or the subregion\'s.'),
  memberRowId: z.number().int().optional()
    .describe('A division member\'s own row. A division can be a member twice, as parts cut from it, so the division\'s id alone does not name one.'),
  name: z.string().describe('A division member\'s custom name where it has one, as for a part cut from it.'),
  hasChildren: z.boolean().describe('The division has divisions beneath it. Always false for a subregion.'),
  memberType: RegionMemberType,
  isSubregion: z.boolean(),
  color: z.string().nullable().optional().describe('A subregion\'s colour.'),
  path: z.string().describe('A division\'s place in GADM, root first (`Europe > Germany > Bavaria`); a subregion\'s name.'),
  hasCustomGeometry: z.boolean().optional().describe('The division member is a part cut from the division rather than all of it.'),
}).superRefine((member, ctx) => {
  const subregion = member.memberType === 'subregion';
  if (member.isSubregion !== subregion) {
    ctx.addIssue({ code: 'custom', path: ['isSubregion'], message: 'isSubregion says what memberType says' });
  }
  for (const key of ['memberRowId', 'hasCustomGeometry'] as const) {
    if (subregion === (member[key] !== undefined)) {
      ctx.addIssue({ code: 'custom', path: [key], message: `${key} comes with a division member and only with one` });
    }
  }
  if (subregion === (member.color === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['color'], message: 'color comes with a subregion and only with one' });
  }
}).describe('One member of a region: a division, or a part cut from one, or a subregion.');
export type RegionMember = z.infer<typeof RegionMember>;

export const RegionMembers = z.array(RegionMember)
  .describe('A region\'s subregions by name, then its division members. A division a subregion of the same name stands for is left out.');
export type RegionMembers = z.infer<typeof RegionMembers>;

export const CreatedSubregion = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  divisionId: z.number().int().describe('The division the subregion was made for.'),
}).describe('A subregion an edit created for a division.');
export type CreatedSubregion = z.infer<typeof CreatedSubregion>;

export const DivisionsAdded = z.strictObject({
  added: z.number().int().describe('How many divisions the call named.'),
  createdRegions: z.array(CreatedSubregion).optional()
    .describe('Sent when the divisions were added as subregions: the ones that did not exist yet.'),
}).describe('Divisions added to a region, directly or as subregions of it.');
export type DivisionsAdded = z.infer<typeof DivisionsAdded>;

export const DivisionsRemoved = z.strictObject({
  removed: z.number().int().describe('How many member rows went.'),
}).describe('Division members removed from a region.');
export type DivisionsRemoved = z.infer<typeof DivisionsRemoved>;

export const MemberMoved = z.strictObject({
  moved: z.literal(true),
  memberRowId: z.number().int(),
  fromRegionId: z.number().int(),
  toRegionId: z.number().int(),
}).describe('A division member moved to another region. The row keeps its custom name and cut geometry; the answer names it and the two regions.');
export type MemberMoved = z.infer<typeof MemberMoved>;

export const ChildDivisionsAdded = z.strictObject({
  added: z.number().int().describe(
    'How many of the division\'s children now sit in the region: the ones the call named, or all of them where it named'
    + ' none, less any whose assignment to an existing subregion failed.',
  ),
  removedOriginal: z.boolean()
    .describe('The division itself was taken out of the region, so it is not counted twice beside its children.'),
  createdRegions: z.array(CreatedSubregion).describe('The subregions made for them; empty when they went in as division members.'),
}).describe('A division member\'s children added to the region, as subregions or as members.');
export type ChildDivisionsAdded = z.infer<typeof ChildDivisionsAdded>;

export const SubregionFlattened = z.strictObject({
  movedDivisions: z.number().int().describe('Member rows moved to the parent, a cut part counted as its own row; a whole division the parent already held whole is dropped, not counted.'),
  deletedRegion: z.literal(true),
}).describe('A subregion folded into its parent: its divisions, and its descendants\', moved up, and the subregion deleted.');
export type SubregionFlattened = z.infer<typeof SubregionFlattened>;

export const SubregionsExpanded = z.strictObject({
  createdRegions: z.array(CreatedSubregion),
  expandedCount: z.number().int(),
}).describe('Each division member of a region turned into a subregion holding it.');
export type SubregionsExpanded = z.infer<typeof SubregionsExpanded>;

export const DivisionUsageCounts = z.record(z.string(), z.number().int())
  .describe('For each division asked about that some region of the world view holds, how many regions hold it, by division id.');
export type DivisionUsageCounts = z.infer<typeof DivisionUsageCounts>;

export const Polygon = z.strictObject({
  type: z.literal('Polygon'),
  coordinates: z.array(z.array(z.array(z.number()))).describe('Rings, the outer first, of [lng, lat] positions.'),
}).describe('An area in one piece, in GeoJSON.');
export type Polygon = z.infer<typeof Polygon>;

// A stored outline is a MultiPolygon, and a simplified one is not always:
// `ST_SimplifyPreserveTopology` answers a Polygon for a MultiPolygon of one piece.
export const AreaGeometry = z.union([Polygon, MultiPolygon])
  .describe('An area as a simplifying read draws it: one piece or several.');
export type AreaGeometry = z.infer<typeof AreaGeometry>;

export const RegionGeometryProperties = z.strictObject({
  id: z.number().int(),
  isCustomBoundary: z.boolean(),
  usesHull: z.boolean(),
  anchorPoint: AnchorPoint.nullable(),
  displayMode: z.enum(['hull', 'real']).optional()
    .describe('Sent when the hull was asked for: `real` where the region has none and its outline came instead.'),
  crossesDateline: z.boolean().optional()
    .describe('Sent with the hull: whether it crosses the antimeridian, read off the stored focus frame.'),
});
export type RegionGeometryProperties = z.infer<typeof RegionGeometryProperties>;

export const RegionGeometry = z.strictObject({
  type: z.literal('Feature'),
  properties: RegionGeometryProperties,
  geometry: MultiPolygon,
}).describe('A region\'s stored outline, or its hull where that was asked for and exists.');
export type RegionGeometry = z.infer<typeof RegionGeometry>;

export const MemberGeometry = z.strictObject({
  type: z.literal('Feature'),
  properties: z.strictObject({
    memberRowId: z.number().int(),
    divisionId: z.number().int(),
    name: z.string().describe('The member\'s custom name where it has one, as for a part cut from the division.'),
    hasCustomGeom: z.boolean().describe('The geometry is a part cut from the division rather than the division.'),
  }),
  geometry: AreaGeometry.describe('Simplified for editing, at a tolerance of 0.001°.'),
}).describe('One division member of a region, drawn.');
export type MemberGeometry = z.infer<typeof MemberGeometry>;

export const MemberGeometries = z.strictObject({
  type: z.literal('FeatureCollection'),
  features: z.array(MemberGeometry),
}).describe('A region\'s division members, drawn, for the editor.');
export type MemberGeometries = z.infer<typeof MemberGeometries>;

export const DescendantMemberGeometry = z.strictObject({
  type: z.literal('Feature'),
  properties: z.strictObject({
    memberRowId: z.number().int(),
    divisionId: z.number().int(),
    name: z.string(),
    regionName: z.string().describe('The descendant region the member belongs to.'),
    regionId: z.number().int(),
    rootAncestorId: z.number().int().describe('The subregion of the asked-for region that this member sits under.'),
    hasCustomGeom: z.boolean(),
  }),
  geometry: AreaGeometry.describe('Simplified for context, at a tolerance of 0.005°.'),
}).describe('One division member of a region\'s descendants, drawn as context.');
export type DescendantMemberGeometry = z.infer<typeof DescendantMemberGeometry>;

export const DescendantMemberGeometries = z.strictObject({
  type: z.literal('FeatureCollection'),
  features: z.array(DescendantMemberGeometry),
}).describe('The division members of every region beneath a region, drawn as read-only context in the editor.');
export type DescendantMemberGeometries = z.infer<typeof DescendantMemberGeometries>;

export const RegionImageOverlay = z.strictObject({
  regionId: z.number().int(),
  imageDataUrl: z.string().describe('The image as a base64 data URL: PNG, JPEG or WebP.'),
  imageName: z.string(),
  imageWidth: z.number().int(),
  imageHeight: z.number().int(),
  corners: z.tuple([
    z.tuple([z.number(), z.number()]), z.tuple([z.number(), z.number()]),
    z.tuple([z.number(), z.number()]), z.tuple([z.number(), z.number()]),
  ]).describe("Where the image's corners lie, [lng, lat] each: top left, top right, bottom right, bottom left."),
  opacity: z.number(),
  updatedAt: z.string().describe('When it was last saved, ISO 8601.'),
  sourceUrl: z.string().nullable()
    .describe('The region map address the image was loaded from, whose credit it carries; null for an uploaded file.'),
}).describe("A region's reference map in the Create Subregions dialog (#595): an admin's working material, never shown to a visitor.");
export type RegionImageOverlay = z.infer<typeof RegionImageOverlay>;

export const RegionSubdivisionGroups = z.strictObject({
  groups: z.array(z.strictObject({
    name: z.string(),
    color: z.string().nullable().describe('The colour picked for the group, #rrggbb; null for the palette\'s.'),
    existingRegionId: z.number().int().nullable().describe('The child region the group fills instead of a new one.'),
    memberRowIds: z.array(z.number().int()).describe('The region_members rows in the group: only rows still in the region.'),
  })),
}).describe("A region's groups in the Create Subregions dialog (#595), in their order: an admin's working material.");
export type RegionSubdivisionGroups = z.infer<typeof RegionSubdivisionGroups>;
