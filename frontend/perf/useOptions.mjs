/** Reads the command line of the runner that uses the screen (`use.mjs`). */
import { parseArgs } from 'node:util';
import { readSides, readRuns } from './deviceOptions.mjs';
import { chooseProfiles } from './deviceProfiles.mjs';
import { PAGE_NAMES } from './useScenarios.mjs';

const OPTIONS = {
  pages: { type: 'string' },
  runs: { type: 'string', default: '5' },
  profile: { type: 'string', default: 'desktop' },
  old: { type: 'string' },
  new: { type: 'string' },
  connect: { type: 'string' },
  'world-view': { type: 'string', default: '2' },
  region: { type: 'string', default: '2428' },
  city: { type: 'string', default: '2459' },
  dots: { type: 'string', default: '12,48' },
};

/**
 * `sides` are the versions to use, as `deviceOptions.mjs` reads them; `connect`
 * is the port of a browser somebody has started already, and undefined where
 * the runner starts its own. `dots` is where in the region its dots are
 * pointed at: another region needs another place.
 */
export function readOptions(argv) {
  const { values } = parseArgs({ args: argv, options: OPTIONS });
  const pages = values.pages === undefined ? PAGE_NAMES : values.pages.split(',').map((name) => name.trim());
  const stranger = pages.find((name) => !PAGE_NAMES.includes(name));
  if (stranger !== undefined) throw new Error(`no page "${stranger}"; there are ${PAGE_NAMES.join(', ')}`);
  const [profile, ...others] = chooseProfiles(values.profile);
  if (others.length > 0) throw new Error(`--profile is one device, got "${values.profile}"`);
  if (profile.name === 'phone') {
    throw new Error('a phone has no pointer to hover with and shows another layout, so nothing here plays it; --profile is desktop or laptop');
  }
  return {
    pages,
    runs: readRuns(values.runs),
    profile,
    sides: readSides(values),
    connect: values.connect === undefined ? undefined : readPort(values.connect),
    dots: readDots(values.dots),
    ids: {
      worldView: readId('--world-view', values['world-view']),
      region: readId('--region', values.region),
      city: readId('--city', values.city),
    },
  };
}

function readPort(text) {
  const port = Number(text);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`--connect is the port of a browser started with --remote-debugging-port, such as 9222, got "${text}"`);
  }
  return port;
}

function readDots(text) {
  const [longitude, latitude] = text.split(',').map(Number);
  if (!/^-?[\d.]+,-?[\d.]+$/.test(text) || Number.isNaN(longitude + latitude) || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) {
    throw new Error(`--dots is a longitude and a latitude, such as 12,48, got "${text}"`);
  }
  return [longitude, latitude];
}

function readId(flag, text) {
  if (!/^\d+$/.test(text)) throw new Error(`${flag} is an id, a whole number, got "${text}"`);
  return Number(text);
}
