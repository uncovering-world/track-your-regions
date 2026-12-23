/**
 * The shapes the gold keeps (#3430). A ground named in another open source than
 * OpenStreetMap is read by nobody's tag, so its shape stands beside the file
 * that names it, `gold/<city>/shapes/<slug>.geojson`, where the source's licence
 * lets it be published: a GeoJSON Feature of a polygon or a line, in one piece
 * or several. The statement in the YAML file is what names the source, the
 * feature and the licence, and the shape says nothing of them.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { SLUG, isDataset, isOpen, statementsOf, statementValue, type GoldFile } from './fileSchema.js';

export const SHAPES = 'shapes';
const SUFFIX = '.geojson';

const position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const path = z.array(position).min(2);
const ring = z.array(position).min(4).refine((points) => {
  const [first, last] = [points[0], points.at(-1)];
  return first?.[0] === last?.[0] && first?.[1] === last?.[1];
}, 'a ring ends where it starts');
const polygon = z.array(ring).min(1);

const geometrySchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('Polygon'), coordinates: polygon }),
  z.strictObject({ type: z.literal('MultiPolygon'), coordinates: z.array(polygon).min(1) }),
  z.strictObject({ type: z.literal('LineString'), coordinates: path }),
  z.strictObject({ type: z.literal('MultiLineString'), coordinates: z.array(path).min(1) }),
]);
const featureSchema = z.strictObject({ type: z.literal('Feature'), properties: z.strictObject({}), geometry: geometrySchema });

export type KeptShape = z.infer<typeof geometrySchema>;

/** What a shape is given to: a gold subject as read. */
interface Holder { data: GoldFile; shape?: KeptShape }

/** The field a shape is the value of: a polygon is an outline, a line a line. */
function fieldOf(shape: KeptShape): 'outline' | 'line' {
  return shape.type.endsWith('Polygon') ? 'outline' : 'line';
}

/** One kept shape's file, or null with what is wrong of it told. */
function readShape(file: string, label: string, problems: string[]): KeptShape | null {
  let written: unknown;
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file listed from the repository's gold folder
    written = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    problems.push(`${label}: not JSON (${error instanceof Error ? error.message : String(error)})`);
    return null;
  }
  const parsed = featureSchema.safeParse(written);
  if (parsed.success) return parsed.data.geometry;
  for (const issue of parsed.error.issues.slice(0, 1)) problems.push(`${label}: ${issue.path.map(String).join('.')}: ${issue.message}`);
  return null;
}

/** The datasets a subject's outline or line names. */
function datasetsOf(subject: Holder | undefined, field: 'outline' | 'line') {
  return statementsOf((subject?.data.statements as Record<string, unknown> | undefined)?.[field]).map(statementValue).filter(isDataset);
}

/** Each dataset under an open licence has its shape kept: a shape left out of the repository is told here. */
export function checkShapesKept(subjects: Map<string, Holder>, problems: string[]): void {
  for (const [key, subject] of subjects) {
    const licensed = [...datasetsOf(subject, 'outline'), ...datasetsOf(subject, 'line')].some(isOpen);
    if (licensed && !subject.shape) problems.push(`${key}.yaml: names a dataset under an open licence, and keeps no shape of it in ${SHAPES}/`);
  }
}

/** A city's kept shapes, each given to the subject whose outline or line names the dataset it is of. */
export function readShapes(goldDir: string, city: string, subjects: Map<string, Holder>, problems: string[]): void {
  const dir = join(goldDir, city, SHAPES);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a folder of the repository's gold folder
  if (!existsSync(dir)) return;
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the same folder
  for (const name of readdirSync(dir).sort()) {
    const label = `${city}/${SHAPES}/${name}`;
    const slug = name.slice(0, -SUFFIX.length);
    if (!name.endsWith(SUFFIX) || !SLUG.test(slug)) {
      problems.push(`${label}: a shapes folder holds <slug>${SUFFIX} files only`);
      continue;
    }
    const shape = readShape(join(dir, name), label, problems);
    if (!shape) continue;
    const field = fieldOf(shape);
    const subject = subjects.get(`${city}/${slug}`);
    const named = datasetsOf(subject, field);
    if (!subject || named.length !== 1) problems.push(`${label}: the ${field} of ${city}/${slug}.yaml names no one dataset this shape is of`);
    else if (named[0] && !isOpen(named[0])) problems.push(`${label}: the dataset's licence is "${named[0].licence}", so its shape is not kept`);
    else subject.shape = shape;
  }
}
