/**
 * No headless run asks a public tile server (#2351): every host outside the
 * maps are drawn from is one Chrome is told does not resolve, and every lane
 * launches Chrome with that switch.
 */
import { describe, expect, it } from 'vitest';
import { BASEMAP_STYLE_URL } from '../src/constants/mapStyles';
import atlasLayers from '../src/components/regionMap/AtlasLayers.tsx?raw';
import playwrightConfig from '../playwright.config';
import devicesRunner from '../perf/devices.mjs?raw';
import lighthouseRunner from '../perf/lighthouse.mjs?raw';
import useRunner from '../perf/use.mjs?raw';
import {
  NO_UNSERVED_BASEMAP_FLAG, UNSERVED_BASEMAP_HOSTS, withoutUnservedBasemap,
} from './unservedBasemap.mjs';

describe('the basemap no headless run asks', () => {
  it('covers every host outside the maps are drawn from', () => {
    const addresses = [BASEMAP_STYLE_URL, /url="(https:[^"]+)"/.exec(atlasLayers)[1]];
    for (const address of addresses) expect(UNSERVED_BASEMAP_HOSTS).toContain(new URL(address).hostname);
  });

  it('tells Chrome each of those hosts does not resolve', () => {
    expect(NO_UNSERVED_BASEMAP_FLAG).toBe('--host-resolver-rules=MAP tiles.openfreemap.org ~NOTFOUND');
  });

  it('adds the switch to a run\'s flags, and refuses resolver rules it would replace', () => {
    expect(withoutUnservedBasemap(['--headless=new'])).toEqual(['--headless=new', NO_UNSERVED_BASEMAP_FLAG]);
    expect(() => withoutUnservedBasemap(['--host-resolver-rules=MAP example.org 127.0.0.1'])).toThrow(/already set/);
  });

  it('is on every Playwright spec\'s browser', () => {
    expect(playwrightConfig.use?.launchOptions?.args).toContain(NO_UNSERVED_BASEMAP_FLAG);
    for (const project of playwrightConfig.projects ?? []) {
      expect(project.use?.launchOptions).toBeUndefined();
    }
  });

  it.each([['Lighthouse', lighthouseRunner], ['devices', devicesRunner], ['use', useRunner]])('is on the %s runner\'s browser', (_name, runner) => {
    // A runner launches Chrome at import, so its launch is read rather than run.
    expect(runner).toMatch(/chromeFlags: withoutUnservedBasemap\(budgets\.chromeFlags/);
  });
});
