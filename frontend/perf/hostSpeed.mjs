/** How fast this machine is now, on Lighthouse's `benchmarkIndex` scale, asked in the browser a runner measures with. */
import { pageFunctions } from 'lighthouse/core/lib/page-functions.js';
import { isAsFastAs } from './deviceProfiles.mjs';
import { spreadOf } from './deviceTable.mjs';
import { evaluateInTab } from './tab.mjs';

/** The speed a command's runs are held to, read once at its start. */
export async function measureHost(port) {
  // The first reading is of code the browser has not compiled yet.
  await readBenchmarkIndex(port);
  return medianBenchmarkIndex(port);
}

/** Reads the speed again for up to a minute, until other work leaves the machine as fast as it was. */
export async function indexOnceAsFastAs(port, hostIndex) {
  let now = await medianBenchmarkIndex(port);
  for (let tries = 0; tries < 4 && !isAsFastAs(hostIndex, now); tries += 1) {
    await new Promise((resolve) => { setTimeout(resolve, 10_000); });
    now = await medianBenchmarkIndex(port);
  }
  return now;
}

function readBenchmarkIndex(port) {
  return evaluateInTab(port, `(${pageFunctions.computeBenchmarkIndex.toString()})()`);
}

/** Lighthouse's own benchmark three times, a second each: one reading can meet another process's work. */
async function medianBenchmarkIndex(port) {
  const readings = [];
  for (let i = 0; i < 3; i += 1) readings.push(await readBenchmarkIndex(port));
  return spreadOf(readings).median;
}
