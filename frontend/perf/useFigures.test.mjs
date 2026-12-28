import { describe, expect, it } from 'vitest';
import { blame, inputFigures, middleAnswer, movementFigures, percentile } from './useFigures.mjs';

const script = (name, duration) => ({ name, duration });

describe('percentile', () => {
  it('is a value that was measured, the nearest rank', () => {
    const hundred = Array.from({ length: 100 }, (_, at) => 100 - at);
    expect(percentile(hundred, 0.95)).toBe(95);
    expect(percentile([16, 17, 90], 0.95)).toBe(90);
    expect(percentile([], 0.95)).toBeUndefined();
  });
});

describe('inputFigures', () => {
  it('takes the longest event of the click, and no event of another input', () => {
    expect(inputFigures([
      { name: 'pointerover', interactionId: 0, codeMs: 300, duration: 400 },
      { name: 'pointerdown', interactionId: 7, codeMs: 4, duration: 24 },
      { name: 'click', interactionId: 7, codeMs: 61, duration: 96 },
    ])).toEqual({ paint: 96, code: 61 });
  });

  it('says 16 ms of a click too quick for the browser to report', () => {
    expect(inputFigures([])).toEqual({ paint: 16, code: 0 });
  });
});

describe('movementFigures', () => {
  it('counts late frames, long ones and those long by their scripts', () => {
    const figures = movementFigures({
      gaps: [16.7, 16.7, 16.7, 33.4],
      longFrames: [{ scripts: [script('a', 30), script('b', 25)] }, { scripts: [script('a', 6)] }],
    }, 20);
    expect(figures).toEqual({ p95: 33.4, late: 0.25, long: 2, script: 5, longScript: 1 });
  });

  it('knows nothing where no frame came', () => {
    expect(movementFigures({ gaps: [], longFrames: [] }, 20)).toMatchObject({ p95: undefined, late: undefined, script: undefined });
  });
});

describe('blame', () => {
  it('adds up a script over the frames it held, the longest first', () => {
    const frames = [{ scripts: [script('a', 30), script('b', 40)] }, { scripts: [script('a', 25)] }, { scripts: [script('c', 1)] }];
    expect(blame(frames, ({ name }) => name)).toEqual([{ name: 'a', ms: 55 }, { name: 'b', ms: 40 }, { name: 'c', ms: 1 }]);
  });
});

describe('middleAnswer', () => {
  it('counts an answer that never came as slower than any that did', () => {
    expect(middleAnswer([10, 30, 20])).toBe(20);
    expect(middleAnswer([10, 11, undefined, 40, 12])).toBe(12);
    expect(middleAnswer([10, 10, undefined, undefined])).toBeUndefined();
  });
});
