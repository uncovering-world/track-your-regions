import { describe, expect, it } from 'vitest';
import { exportFileName } from './accountExport.js';

describe('exportFileName', () => {
  it('names the day in UTC and the format, and nobody', () => {
    const madeAt = new Date('2026-12-22T23:59:00Z');
    expect(exportFileName(madeAt, 'json')).toBe('track-your-regions-2026-12-22.json');
    expect(exportFileName(madeAt, 'csv')).toBe('track-your-regions-2026-12-22.csv');
  });
});
