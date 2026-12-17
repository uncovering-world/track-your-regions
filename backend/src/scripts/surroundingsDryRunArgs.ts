/**
 * The command line of the surroundings dry run (`surroundingsDryRun.ts`,
 * #3095), read before anything is asked of the database: one mode, every
 * option with its operand, and nothing else.
 */

export const USAGE = 'Usage: surroundings:dry-run -- --without <source id> | --save-members <file> | --before <file> [--changed <source id>]...';

/** What the person running it asked for. */
export type DryRunArgs =
  | { mode: 'without'; sourceId: number }
  | { mode: 'save'; file: string }
  | { mode: 'before'; file: string; changed: number[] };

const OPTIONS = ['--without', '--save-members', '--before', '--changed'] as const;
type Option = (typeof OPTIONS)[number];

/** A source id from the command line, or a stop that says what was given. */
function sourceId(value: string): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error(`A source id is a whole number, at least 1: got ${value}. ${USAGE}`);
  return id;
}

/**
 * The options after the script's name, read pairwise: an option whose operand
 * is missing, or is another option, stops the run, as does anything else the
 * line holds.
 */
export function parseDryRunArgs(args: readonly string[]): DryRunArgs {
  const given = new Map<Option, string[]>();
  for (let i = 0; i < args.length; i += 2) {
    const option = args[i] as Option;
    if (!OPTIONS.includes(option)) throw new Error(`Not an option of the dry run: ${args[i]}. ${USAGE}`);
    const operand = args[i + 1];
    if (operand === undefined || operand.startsWith('--')) throw new Error(`${option} needs a value. ${USAGE}`);
    given.set(option, [...(given.get(option) ?? []), operand]);
  }
  const modes = (['--without', '--save-members', '--before'] as const).filter((option) => given.has(option));
  if (modes.length !== 1 || given.get(modes[0])!.length > 1) throw new Error(USAGE);
  if (given.has('--changed') && modes[0] !== '--before') throw new Error(`--changed goes with --before alone. ${USAGE}`);
  const [value] = given.get(modes[0])!;
  if (modes[0] === '--without') return { mode: 'without', sourceId: sourceId(value) };
  if (modes[0] === '--save-members') return { mode: 'save', file: value };
  return { mode: 'before', file: value, changed: (given.get('--changed') ?? []).map(sourceId) };
}
