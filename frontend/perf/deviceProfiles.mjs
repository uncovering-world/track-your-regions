/**
 * The devices a page is measured as (`devices.mjs`): the desktop the page lane
 * uses, an inexpensive phone on a slow connection and an inexpensive laptop.
 * The last two are played by the browser, never a real device.
 *
 * Every number here is published, and its source stands beside it
 * (docs/tech/performance.md § A slow phone and a slow laptop, played).
 */
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import { throttling } from 'lighthouse/core/config/constants.js';

/**
 * How fast a device's processor is, on Lighthouse's `benchmarkIndex` scale.
 *
 * phone: `lowScore` in Chrome DevTools' own calibration, "a low-tier device
 * (like a Moto G4 Power 2022)", the phone whose screen Lighthouse emulates
 * (front_end/panels/mobile_throttling/CalibrationController.ts).
 *
 * laptop: the lower end of Lighthouse's Low-End Desktop class, 1000-1500
 * (lighthouse/docs/throttling.md § Benchmarking CPU Power).
 */
const PHONE_INDEX = 264;
const LAPTOP_INDEX = 1000;

/**
 * The connection three users of four do no worse than, 9 Mbps down, 3 up and
 * 100 ms there and back (The Performance Inequality Gap, 2026), in the terms
 * Lighthouse states its own presets in: a request is delayed and slowed by
 * its factors when the browser, not the model, plays the connection.
 */
const { DEVTOOLS_RTT_ADJUSTMENT_FACTOR: RTT_FACTOR, DEVTOOLS_THROUGHPUT_ADJUSTMENT_FACTOR: THROUGHPUT_FACTOR } = throttling;
const THREE_OF_FOUR = {
  rttMs: 100,
  throughputKbps: 9 * 1024,
  requestLatencyMs: 100 * RTT_FACTOR,
  downloadThroughputKbps: 9 * 1024 * THROUGHPUT_FACTOR,
  uploadThroughputKbps: 3 * 1024 * THROUGHPUT_FACTOR,
};

const PROFILES = {
  desktop: {
    machine: "this machine's own processor, a desktop screen",
    connection: '10 Mbps, 40 ms',
    played: 'the connection is played',
    index: null,
    config: desktopConfig,
  },
  phone: {
    machine: `an inexpensive phone (Moto G Power 2022 class, benchmarkIndex ${PHONE_INDEX})`,
    connection: 'slow 4G: 1.6 Mbps, 150 ms',
    played: 'played by the browser, not a real phone',
    index: PHONE_INDEX,
    config: { extends: 'lighthouse:default', settings: { throttling: throttling.mobileSlow4G } },
  },
  laptop: {
    machine: `an inexpensive laptop (low-end desktop class, benchmarkIndex ${LAPTOP_INDEX})`,
    connection: '9 Mbps, 100 ms',
    played: 'played by the browser, not a real laptop',
    index: LAPTOP_INDEX,
    config: { ...desktopConfig, settings: { ...desktopConfig.settings, throttling: THREE_OF_FOUR } },
  },
};

export const PROFILE_NAMES = Object.keys(PROFILES);
export const METHODS = ['simulate', 'devtools'];

/** A run whose processor and connection are really slowed outlasts Lighthouse's 45 s. */
const SLOWED_LOAD_LIMIT_MS = 180_000;

/** The profiles a comma-separated list names, in the order they are declared; all of them for none. */
export function chooseProfiles(list) {
  const asked = list === undefined ? PROFILE_NAMES : list.split(',').map((name) => name.trim());
  const unknown = asked.find((name) => !PROFILE_NAMES.includes(name));
  if (unknown !== undefined) {
    throw new Error(`no profile "${unknown}"; there are ${PROFILE_NAMES.join(', ')}`);
  }
  return PROFILE_NAMES.filter((name) => asked.includes(name)).map((name) => ({ name, ...PROFILES[name] }));
}

/**
 * How many times slower the processor is made, so that a machine measured at
 * `hostIndex` stands for the profile's device whichever machine it is: 1 for
 * the desktop, which is never slowed, and null where the machine is slower
 * than the device it should play. Cut to hundredths, as the browser reads it.
 */
export function slowdownFor(profile, hostIndex) {
  if (profile.index === null) return 1;
  if (!Number.isFinite(hostIndex) || hostIndex <= 0) {
    throw new Error(`this machine's benchmarkIndex could not be read: ${hostIndex}`);
  }
  if (hostIndex < profile.index) return null;
  return Math.floor((hostIndex / profile.index) * 100) / 100;
}

/** How far the machine's speed may be from the one the slowdown was worked out from. */
const SAME_SPEED = 0.15;

/** Whether a machine measured at `now` still plays the device its slowdown was worked out for at `hostIndex`. */
export function isAsFastAs(hostIndex, now) {
  return Math.abs(now - hostIndex) <= SAME_SPEED * hostIndex;
}

/**
 * How the slowdown is applied. The desktop stays the page lane's own run
 * whatever is asked for: `simulate` always.
 */
export function methodOf(profile, method) {
  return profile.index === null ? 'simulate' : method;
}

/** The Lighthouse config of one run. The desktop's is the page lane's, untouched. */
export function configFor(profile, slowdown, method) {
  if (profile.index === null) return profile.config;
  const { settings } = profile.config;
  return {
    ...profile.config,
    settings: {
      ...settings,
      throttlingMethod: method,
      throttling: { ...settings.throttling, cpuSlowdownMultiplier: slowdown },
      ...(method === 'devtools' ? { maxWaitForLoad: SLOWED_LOAD_LIMIT_MS } : {}),
    },
  };
}

/** What a result says of the device it stands for. */
export function describeProfile(profile, method) {
  const how = profile.index === null ? '' : ` (${methodOf(profile, method)})`;
  return `${profile.name}: ${profile.machine}; ${profile.connection}; ${profile.played}${how}`;
}
