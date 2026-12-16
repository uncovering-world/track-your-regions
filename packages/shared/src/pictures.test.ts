import { describe, it, expect } from 'vitest';
import {
  PICTURE_HOSTS, isPictureHost, namesAPictureFile, isCommonsPath, isUploadHost, isDescriptionPage,
  HELD_CREDIT_FIELD, pictureCreditPartner, commonsUploadFileName, commonsFilePage,
} from './pictures.js';

describe('the picture hosts', () => {
  it('admit a host and its subdomains, and nothing that merely ends in one', () => {
    for (const host of PICTURE_HOSTS) {
      expect(isPictureHost(host)).toBe(true);
      expect(isPictureHost(`en.${host}`)).toBe(true);
      expect(isPictureHost(`evil-${host}`)).toBe(false);
    }
    // The World Heritage Centre's own pictures (#557): linked to, never drawn.
    expect(isPictureHost('whc.unesco.org')).toBe(false);
  });

  it('read a Commons file off the upload host by its path, not its host', () => {
    expect(isUploadHost('upload.wikimedia.org')).toBe(true);
    expect(isCommonsPath('upload.wikimedia.org', '/wikipedia/commons/a/ab/Louvre.jpg')).toBe(true);
    // The English Wikipedia's own uploads include fair-use files.
    expect(isCommonsPath('upload.wikimedia.org', '/wikipedia/en/a/ab/Poster.jpg')).toBe(false);
    // Any other host names no wiki's uploads, so the path says nothing.
    expect(isCommonsPath('commons.wikimedia.org', '/wiki/Special:FilePath/Louvre.jpg')).toBe(true);
  });
});

describe('what names a picture file', () => {
  it('is the extension of the decoded name, in any case', () => {
    expect(namesAPictureFile('/wiki/Special:FilePath/Louvre.JPG')).toBe(true);
    expect(namesAPictureFile('/wiki/Special:FilePath/Mus%C3%A9e%20du%20Louvre.jpg')).toBe(true);
    expect(namesAPictureFile('/wiki/Special:FilePath/Louvre%2Ejpg')).toBe(true);
    // Commons serves these under the same shape, and none is a picture.
    expect(namesAPictureFile('/wiki/Special:FilePath/Nomination.pdf')).toBe(false);
    expect(namesAPictureFile('/wiki/Special:FilePath/Tour.webm')).toBe(false);
    // A path that does not decode names no file this rule admits.
    expect(namesAPictureFile('/wiki/Special:FilePath/%E0%A4%A.jpg')).toBe(false);
  });

  it('tells the page about a file from the file', () => {
    expect(isDescriptionPage('/wiki/File:Louvre.jpg')).toBe(true);
    expect(isDescriptionPage('/wiki/file:Louvre.jpg')).toBe(true);
    expect(isDescriptionPage('/wiki/Special:FilePath/Louvre.jpg')).toBe(false);
    expect(isDescriptionPage('/wikipedia/commons/a/ab/Louvre.jpg')).toBe(false);
    expect(isDescriptionPage('/wiki/%E0%A4%A')).toBe(true);
  });
});

describe('a held picture and its credit are one answer', () => {
  it.each([
    ['object', 'imageUrl'],
    ['part', 'image_url'],
  ] as const)('pairs the %s picture with the credit, both ways', (level, picture) => {
    expect(pictureCreditPartner(picture, level)).toBe(HELD_CREDIT_FIELD);
    expect(pictureCreditPartner(HELD_CREDIT_FIELD, level)).toBe(picture);
  });

  it('does not pair the other level\'s spelling, or any other field', () => {
    expect(pictureCreditPartner('image_url', 'object')).toBeUndefined();
    expect(pictureCreditPartner('imageUrl', 'part')).toBeUndefined();
    expect(pictureCreditPartner('name', 'object')).toBeUndefined();
  });
});

describe('the file name of a Commons file on the upload host (#1270)', () => {
  it('reads a file and a thumbnail of it, on the host or a subdomain', () => {
    expect(commonsUploadFileName('upload.wikimedia.org', '/wikipedia/commons/6/6a/Mona_Lisa.jpg')).toBe('Mona_Lisa.jpg');
    expect(commonsUploadFileName('upload.wikimedia.org', '/wikipedia/commons/thumb/6/6a/Mona_Lisa.jpg/330px-Mona_Lisa.jpg'))
      .toBe('Mona_Lisa.jpg');
    expect(commonsUploadFileName('x.upload.wikimedia.org', '/wikipedia/commons/a/a7/Louvre.jpg')).toBe('Louvre.jpg');
  });

  it("reads nothing off another wiki's upload or another host", () => {
    expect(commonsUploadFileName('upload.wikimedia.org', '/wikipedia/en/6/6a/Mona_Lisa.jpg')).toBeNull();
    expect(commonsUploadFileName('commons.wikimedia.org', '/wikipedia/commons/6/6a/Mona_Lisa.jpg')).toBeNull();
  });
});

describe("the Commons page about a picture's file (#657)", () => {
  it('is the page a credit names, as Commons spells it', () => {
    // Pairs as the catalogue stores them: the picture and its credit's `detailsUrl`.
    expect(commonsFilePage('http://commons.wikimedia.org/wiki/Special:FilePath/Hungary%2C%20Pest.jpg'))
      .toBe('https://commons.wikimedia.org/wiki/File:Hungary%2C_Pest.jpg');
    expect(commonsFilePage("http://commons.wikimedia.org/wiki/Special:FilePath/King%20Alfred%27s%20Tower%20view%20from%20west.jpg"))
      .toBe("https://commons.wikimedia.org/wiki/File:King_Alfred's_Tower_view_from_west.jpg");
    expect(commonsFilePage('http://commons.wikimedia.org/wiki/Special:FilePath/Hisar%20Mosque%20%28October%202018%29.jpg'))
      .toBe('https://commons.wikimedia.org/wiki/File:Hisar_Mosque_(October_2018).jpg');
    expect(commonsFilePage('http://commons.wikimedia.org/wiki/Special:FilePath/Kisha%20Fran%C3%A7eskane%20-%20Shkod%C3%ABr%2001.jpg'))
      .toBe('https://commons.wikimedia.org/wiki/File:Kisha_Fran%C3%A7eskane_-_Shkod%C3%ABr_01.jpg');
  });

  it('names no page for a picture served any other way', () => {
    expect(commonsFilePage('/images/experiences/bamiyan.jpg')).toBeNull();
    expect(commonsFilePage('https://upload.wikimedia.org/wikipedia/commons/6/6a/Mona_Lisa.jpg')).toBeNull();
    expect(commonsFilePage('http://commons.wikimedia.org/wiki/Special:FilePath/Broken%E0%A4.jpg')).toBeNull();
    expect(commonsFilePage(null)).toBeNull();
  });
});
