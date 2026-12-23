/**
 * The order of the kinds the catalogue lacks, read out of the generated ranking
 * (`db/catalogue-coverage/missing-kinds.md`, ADR-0307), and what moved between
 * two versions of it. The gate says it when the file is stale, `/coverage-check
 * kinds` starts from it, and a pull request's description owes a word on it.
 */

export const RANKING_FILE = 'db/catalogue-coverage/missing-kinds.md';

/** A ranked line opens with its place and names the kind by its slug in code marks. */
const RANKED = /^\| \d+ \| .*?`([a-z0-9-]+)`/gm;

/** The kinds' slugs, first to last; those the rule leaves off are not among them. */
export function rankedKinds(ranking: string): string[] {
  return [...ranking.matchAll(RANKED)].map(([, slug]) => slug);
}

export interface KindMoves {
  entered: string[];
  left: string[];
  /** The fewest kinds whose move explains the new order: one that jumps past ten others moved, and the ten did not. */
  moved: { slug: string; from: number; to: number }[];
}

/** The longest run of `after` that stands in the order of `before`: what did not move. */
function kept(before: readonly string[], after: readonly string[]): Set<string> {
  const best: { length: number; previous: number }[] = [];
  let last = -1;
  after.forEach((slug, at) => {
    let previous = -1;
    for (let i = 0; i < at; i += 1) {
      if (before.indexOf(after[i]) < before.indexOf(slug) && (previous < 0 || best[i].length > best[previous].length)) previous = i;
    }
    best.push({ length: previous < 0 ? 1 : best[previous].length + 1, previous });
    if (last < 0 || best[at].length > best[last].length) last = at;
  });
  const run = new Set<string>();
  for (let at = last; at >= 0; at = best[at].previous) run.add(after[at]);
  return run;
}

export function kindMoves(before: readonly string[], after: readonly string[]): KindMoves {
  const both = { before: before.filter(slug => after.includes(slug)), after: after.filter(slug => before.includes(slug)) };
  const still = kept(both.before, both.after);
  return {
    entered: after.filter(slug => !before.includes(slug)),
    left: before.filter(slug => !after.includes(slug)),
    moved: both.after.filter(slug => !still.has(slug))
      .map(slug => ({ slug, from: before.indexOf(slug) + 1, to: after.indexOf(slug) + 1 })),
  };
}

/** One sentence a kind; none where the order is the same. */
export function movesInWords({ entered, left, moved }: KindMoves): string[] {
  return [
    ...entered.map(slug => `${slug} entered the ranking`),
    ...left.map(slug => `${slug} left the ranking`),
    // Another kind's entry or exit can leave the number as it was.
    ...moved.map(({ slug, from, to }) => (from === to ? `${slug} changed its order among the others and stays at place ${to}` : `${slug} went from place ${from} to ${to}`)),
  ];
}
