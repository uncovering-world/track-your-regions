import { describe, expect, it } from 'vitest';
import { isOwnWebsite, isWorldHeritageCentreUrl, TAKEN_OVER_DOMAINS, takenOverDomain, takenOverWords } from './links.js';

describe('isWorldHeritageCentreUrl (#1851)', () => {
  it('names the World Heritage Centre whatever the scheme or the page', () => {
    // Gelati Monastery's, Khajuraho's and Zvartnots' P856 on 2026-10-22.
    expect(isWorldHeritageCentreUrl('http://whc.unesco.org/en/list/710')).toBe(true);
    expect(isWorldHeritageCentreUrl('https://whc.unesco.org/en/list/240/')).toBe(true);
    expect(isWorldHeritageCentreUrl('https://whc.unesco.org/en/list/1011/documents/')).toBe(true);
    expect(isWorldHeritageCentreUrl('HTTPS://WHC.UNESCO.ORG')).toBe(true);
  });

  it('leaves every other address alone, UNESCO\'s other sites and look-alikes included', () => {
    expect(isWorldHeritageCentreUrl('https://www.louvre.fr')).toBe(false);
    expect(isWorldHeritageCentreUrl('https://www.unesco.org/en/articles/x')).toBe(false);
    expect(isWorldHeritageCentreUrl('https://whc.unesco.org.example.com/en/list/710')).toBe(false);
    expect(isWorldHeritageCentreUrl('https://example.com/?u=https://whc.unesco.org')).toBe(false);
  });
});

describe('a domain a stranger has taken (#3542)', () => {
  it('is known under any scheme, page, port, case and subdomain', () => {
    for (const url of ['https://monuraf.net', 'http://www.monuraf.net/en?x=1', 'HTTPS://MONURAF.NET.:443/', ' http://shop.monuraf.net#a']) {
      expect(takenOverDomain(url)?.domain, url).toBe('monuraf.net');
      expect(isOwnWebsite(url), url).toBe(false);
    }
  });

  it('is not seen in a look-alike, a path or a query', () => {
    for (const url of ['https://notmonuraf.net', 'https://monuraf.net.example.com', 'https://example.com/monuraf.net', 'https://example.com/?u=https://monuraf.net', '']) {
      expect(takenOverDomain(url), url).toBeNull();
      expect(isOwnWebsite(url), url).toBe(true);
    }
  });

  it('says why in words, and nothing of another address', () => {
    expect(takenOverWords('http://skmpsc.org/')).toBe(
      'skmpsc.org was the website of the Kalka Mandir, Delhi. The domain has a new owner: it showed a gambling site on 24 Dec 2026, so no card links it.',
    );
    expect(takenOverWords('https://www.louvre.fr')).toBeNull();
  });

  it('is listed bare, in lower case, with the day it was seen', () => {
    for (const [domain, { was, shows, seen }] of Object.entries(TAKEN_OVER_DOMAINS)) {
      expect(domain).toMatch(/^(?!www\.)[a-z0-9-]+(\.[a-z0-9-]+)+$/);
      expect(seen).toMatch(/^20\d\d-\d\d-\d\d$/);
      expect(was && shows).toBeTruthy();
    }
  });
});

it("is neither UNESCO's page nor a stranger's where it is a place's own website", () => {
  expect(isOwnWebsite('https://whc.unesco.org/en/list/710')).toBe(false);
  expect(isOwnWebsite('https://www.louvre.fr')).toBe(true);
});
