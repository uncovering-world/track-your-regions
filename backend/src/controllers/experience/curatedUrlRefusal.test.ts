import { describe, expect, it } from 'vitest';
import { websiteRefusal } from './curatedUrlRefusal.js';

describe('a website a curator gives', () => {
  it('is refused in words on a domain a stranger has taken (#3542)', () => {
    expect(websiteRefusal('http://www.skmpsc.org/')).toContain('it showed a gambling site');
  });

  it("is refused where it is no link, and taken where it is the place's own or empty", () => {
    expect(websiteRefusal('javascript:alert(1)')).not.toBeNull();
    for (const value of ['https://www.louvre.fr', '', undefined, null]) expect(websiteRefusal(value)).toBeNull();
  });
});
