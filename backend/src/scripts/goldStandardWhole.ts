/**
 * A sight that stands in several places against the gold (#3908):
 *
 *   npm run gold:whole -- --whole moscow/seven-sisters     the towers the site lacks, misplaces or adds
 *   npm run gold:whole -- --whole world/the-thinker        the same of a sculpture's casts
 *
 * It reads the gold folder and, in one read-only transaction, the sight as the site holds it. Then it opens each
 * place's card through the backend's public reads, as a signed-out visitor does (`GOLD_VIEW_API` names the backend,
 * the dev stack's by default), and prints under what name a visitor meets it and which sight it is said to belong to.
 * Like gold:compare, it is a measurement and never blocks a merge.
 */
import { pathToFileURL } from 'node:url';
import { readHeldWhole, compareWhole, goldPartsOf, renderWhole, type HeldPart, type Shown } from '../services/goldStandard/compare/whole.js';
import { goldApi, reader, type PublicGet } from '../services/goldStandard/publicReads.js';
import { statementsOf } from '../services/goldStandard/fileSchema.js';
import { CityReadError, readGold, readOnly } from './goldStandardCompare.js';

interface Card { name: string; part_of: { name: string } | null }
interface Work { id: number; name: string; other_casts?: { work: { name: string } } | null }

/** What the cards say of each place: a place's own card, or the work's row on its museum's card. */
export async function readShown(get: PublicGet, parts: HeldPart[]): Promise<Map<HeldPart, Shown>> {
  const shown = new Map<HeldPart, Shown>();
  for (const part of parts) {
    const card = await get<Card>(`/experiences/${part.placeId}`);
    if (!card) continue;
    if (part.workId === null) {
      shown.set(part, { name: card.name, belongsTo: card.part_of ? [card.part_of.name] : [] });
      continue;
    }
    const works = await get<{ treasures: Work[] }>(`/experiences/${part.placeId}/treasures`);
    const work = works?.treasures.find((held) => held.id === part.workId);
    if (work) shown.set(part, { name: `${work.name}, at ${card.name}`, belongsTo: work.other_casts ? [work.other_casts.work.name] : [] });
  }
  return shown;
}

/** The value of `--whole`: a gold subject's key, `folder/slug`. */
function wholeArg(argv: string[]): string {
  const at = argv.indexOf('--whole');
  const key = at >= 0 ? argv[at + 1] : undefined;
  if (!key) throw new CityReadError('Name the sight: npm run gold:whole -- --whole <folder>/<slug>', 2);
  return key;
}

async function main(): Promise<void> {
  const key = wholeArg(process.argv);
  const { subjects } = readGold().gold;
  const whole = subjects.get(key);
  if (!whole) throw new CityReadError(`No gold file ${key}.`, 2);
  const parts = goldPartsOf(whole, subjects);
  if (parts.length === 0) throw new CityReadError(`No gold file names ${key} as its whole, so there is nothing to compare.`, 2);
  const held = await readOnly((client) => readHeldWhole(client, statementsOf(whole.data.ids?.wikidata).map(String)));
  const report = compareWhole(whole, parts, held.parts, held.whole);
  const get = reader(goldApi());
  const card = held.whole && !held.whole.waiting ? await get<{ cast_group: boolean }>(`/experiences/${held.whole.id}`) : null;
  process.stdout.write(renderWhole(report, await readShown(get, held.parts), card?.cast_group === true));
}

// Only run main() when invoked directly, not when imported by a spec.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    if (err instanceof CityReadError) {
      console.error(err.message);
      process.exit(err.exitCode);
    }
    console.error(err);
    process.exit(1);
  });
}
