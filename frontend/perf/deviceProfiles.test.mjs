import { describe, expect, it } from 'vitest';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import { chooseProfiles, configFor, describeProfile, isAsFastAs, methodOf, slowdownFor } from './deviceProfiles.mjs';

const [desktop, phone, laptop] = chooseProfiles();

/** The range of multipliers the Lighthouse project's calculator gives for its phone, for an index of 1300 and over (lighthouse-cpu-throttling-calculator.vercel.app). */
function calculatorRange(index) {
  const above = (index - 1300) / 233;
  const multiplier = 3 + above;
  const range = Math.max(above, 1.5, 0.3 * multiplier);
  return [multiplier - range / 2, multiplier + range / 2];
}

describe('chooseProfiles', () => {
  it('takes all three when none is named, and the named ones in the declared order', () => {
    expect([desktop.name, phone.name, laptop.name]).toEqual(['desktop', 'phone', 'laptop']);
    expect(chooseProfiles('laptop, phone').map((profile) => profile.name)).toEqual(['phone', 'laptop']);
  });

  it('refuses a name it does not have, an empty one included', () => {
    expect(() => chooseProfiles('phone,tablet')).toThrow('no profile "tablet"; there are desktop, phone, laptop');
    expect(() => chooseProfiles('')).toThrow('no profile ""');
  });
});

describe('isAsFastAs', () => {
  it('takes the usual change from one reading to the next', () => {
    expect(isAsFastAs(4000, 3700)).toBe(true);
    expect(isAsFastAs(4000, 4300)).toBe(true);
  });

  it('refuses a machine that other work has slowed, and one that was slowed at the start', () => {
    expect(isAsFastAs(4000, 2000)).toBe(false);
    expect(isAsFastAs(2000, 4000)).toBe(false);
  });
});

describe('slowdownFor', () => {
  it('brings machines of different speed to the same device', () => {
    // The two GitHub runners of #3714.
    expect(slowdownFor(phone, 3470)).toBeCloseTo(13.14, 6);
    expect(slowdownFor(phone, 2400)).toBeCloseTo(9.09, 6);
    expect(3470 / slowdownFor(phone, 3470)).toBeCloseTo(2400 / slowdownFor(phone, 2400), 0);
    expect(slowdownFor(laptop, 3470)).toBeCloseTo(3.47, 6);
  });

  it.each([3470, 2400])("stays within the range Lighthouse's calculator gives for its phone at %i", (index) => {
    const [low, high] = calculatorRange(index);
    expect(slowdownFor(phone, index)).toBeGreaterThan(low);
    expect(slowdownFor(phone, index)).toBeLessThan(high);
  });

  it('never slows the desktop, whatever the machine', () => {
    expect(slowdownFor(desktop, 3470)).toBe(1);
    expect(slowdownFor(desktop, 200)).toBe(1);
  });

  it('cannot play a device faster than the machine, and plays one just as fast', () => {
    expect(slowdownFor(laptop, 999)).toBeNull();
    expect(slowdownFor(laptop, 1000)).toBe(1);
  });

  it('refuses an index that was not read', () => {
    expect(() => slowdownFor(phone, undefined)).toThrow('could not be read');
    expect(() => slowdownFor(phone, 0)).toThrow('could not be read');
  });
});

describe('configFor', () => {
  it("leaves the desktop the page lane's own config under either method", () => {
    expect(configFor(desktop, 1, methodOf(desktop, 'devtools'))).toBe(desktopConfig);
    expect(methodOf(desktop, 'devtools')).toBe('simulate');
  });

  it("plays the phone with Lighthouse's own phone and slow 4G, at the slowdown worked out", () => {
    const { extends: base, settings } = configFor(phone, 13.14, 'simulate');
    expect(base).toBe('lighthouse:default');
    expect(settings.formFactor).toBeUndefined();
    expect(settings.throttlingMethod).toBe('simulate');
    expect(settings.throttling).toMatchObject({ rttMs: 150, throughputKbps: 1638.4, cpuSlowdownMultiplier: 13.14 });
    expect(settings.maxWaitForLoad).toBeUndefined();
  });

  it('plays the laptop on a desktop screen, and waits longer when the run itself is slowed', () => {
    const { settings } = configFor(laptop, 3.47, 'devtools');
    expect(settings.formFactor).toBe('desktop');
    expect(settings.throttlingMethod).toBe('devtools');
    expect(settings.throttling).toEqual({
      rttMs: 100,
      throughputKbps: 9216,
      requestLatencyMs: 375,
      downloadThroughputKbps: 8294.4,
      uploadThroughputKbps: 2764.8,
      cpuSlowdownMultiplier: 3.47,
    });
    expect(settings.maxWaitForLoad).toBe(180_000);
  });
});

describe('describeProfile', () => {
  it('names the machine and the connection, and says that the device is played', () => {
    expect(describeProfile(phone, 'devtools')).toBe(
      'phone: an inexpensive phone (Moto G Power 2022 class, benchmarkIndex 264); slow 4G: 1.6 Mbps, 150 ms; played by the browser, not a real phone (devtools)',
    );
    expect(describeProfile(laptop, 'simulate')).toContain('9 Mbps, 100 ms; played by the browser, not a real laptop');
    expect(describeProfile(desktop, 'devtools')).toContain('the connection is played');
  });
});
