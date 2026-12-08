import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { liesUnderServedImages } from './servedImages.js';
import { dumpsDir } from '../services/dumps/localCopies.js';

/** A data directory with its served images directory, as the stack mounts it at /app/data. */
let data: string;
let images: string;

beforeEach(() => {
  data = mkdtempSync(join(tmpdir(), 'served-'));
  images = join(data, 'images');
  mkdirSync(images);
});

afterEach(() => {
  rmSync(data, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('a dumps directory inside the one served at /images (#2075)', () => {
  it('is the served directory itself, or a directory under it', () => {
    expect(liesUnderServedImages(images, images)).toBe(true);
    expect(liesUnderServedImages(join(images, 'dumps'), images)).toBe(true);
    expect(liesUnderServedImages(`${images}/`, images)).toBe(true);
  });

  it('is a child whose name only begins with two dots, which the server serves like any other', () => {
    expect(liesUnderServedImages(join(images, '..dumps'), images)).toBe(true);
    const link = join(data, 'dumps');
    mkdirSync(join(images, '..public'));
    symlinkSync(join(images, '..public'), link);
    expect(liesUnderServedImages(link, images)).toBe(true);
  });

  it('is found through a symbolic link that points into it', () => {
    const link = join(data, 'dumps');
    symlinkSync(images, link);
    expect(liesUnderServedImages(link, images)).toBe(true);
  });

  it('is not the data directory, a sibling of the served one, or a name that only starts like it', () => {
    expect(liesUnderServedImages(data, images)).toBe(false);
    expect(liesUnderServedImages(join(data, 'dumps'), images)).toBe(false);
    expect(liesUnderServedImages(join(data, 'images-old'), images)).toBe(false);
  });

  it('is refused as DUMPS_DIR, so no dump, GADM\'s among them, is kept where anyone can download it', () => {
    vi.stubEnv('DUMPS_DIR', join(process.cwd(), 'data', 'images', 'dumps'));
    expect(() => dumpsDir()).toThrow(/served at \/images/);
    vi.stubEnv('DUMPS_DIR', join(process.cwd(), 'data', 'dumps'));
    expect(dumpsDir()).toBe(join(process.cwd(), 'data', 'dumps'));
  });
});
