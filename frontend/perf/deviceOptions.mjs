/** Reads the command line of the played devices' runner (`devices.mjs`). */
import { parseArgs } from 'node:util';
import { chooseProfiles, METHODS } from './deviceProfiles.mjs';

const OPTIONS = {
  profiles: { type: 'string' },
  page: { type: 'string', multiple: true },
  runs: { type: 'string' },
  method: { type: 'string', default: 'devtools' },
  old: { type: 'string' },
  new: { type: 'string' },
  'world-view': { type: 'string' },
  region: { type: 'string' },
  experience: { type: 'string' },
};

/**
 * `sides` are the versions to measure: one unnamed address, or the old and the
 * new one. With no address given it is `undefined` and the runner takes the
 * stack's.
 */
export function readOptions(argv) {
  const { values } = parseArgs({ args: argv, options: OPTIONS });
  if (!METHODS.includes(values.method)) {
    throw new Error(`--method is ${METHODS.join(' or ')}, got "${values.method}"`);
  }
  const runs = values.runs === undefined ? undefined : Number(values.runs);
  if (runs !== undefined && !(Number.isInteger(runs) && runs > 0)) {
    throw new Error(`--runs is a whole number of runs, got "${values.runs}"`);
  }
  if (values.old !== undefined && values.new === undefined) {
    throw new Error('--old needs --new, the address of the version it is compared with');
  }
  return {
    profiles: chooseProfiles(values.profiles),
    pages: values.page,
    runs,
    method: values.method,
    sides: readSides(values),
    env: {
      ...(values['world-view'] && { PERF_WORLD_VIEW: values['world-view'] }),
      ...(values.region && { PERF_REGION: values.region }),
      ...(values.experience && { PERF_EXPERIENCE: values.experience }),
    },
  };
}

function readSides(values) {
  if (values.new === undefined) return undefined;
  const fresh = { name: 'new', address: readAddress('--new', values.new) };
  return values.old === undefined ? [fresh] : [{ name: 'old', address: readAddress('--old', values.old) }, fresh];
}

function readAddress(flag, text) {
  if (!/^https?:\/\//.test(text) || !URL.canParse(text)) {
    throw new Error(`${flag} is an address such as http://localhost:5181, got "${text}"`);
  }
  return new URL(text).origin;
}

/** The two versions take turns at going first, so that neither always meets the warmer machine. */
export function orderOfRound(sides, round) {
  return round % 2 === 1 ? sides : [...sides].reverse();
}
