import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { PlaceShapeField, shapeNowLine, stillAPinLine } from './PlaceShapeField';

/**
 * What a place is on the map, as a curator sets it (#2652): Palace Square is
 * an area by the kind's rule for a square, a serial World Heritage site is
 * shown by its parts whatever is chosen, and an area with no outline of its own
 * stays a pin until one arrives.
 */

const SQUARES = 9;
const HERITAGE = 1;
const square = { shape: 'area', shape_by: 'kinds', boundary_geojson: null, holds_line: false } as const;

describe('the line under the menu', () => {
  it("names the kind's rule and the type it reads", () => {
    expect(shapeNowLine('area', 'kinds', [{ kind_id: SQUARES, type: 'square' }]))
      .toBe("Now: an area, by the kind's rule for a square. Your choice will replace it.");
  });

  it("names the type that sets it, not a World Heritage site's adjective: Meidan Emam is a square", () => {
    expect(shapeNowLine('area', 'kinds', [{ kind_id: HERITAGE, type: 'cultural' }, { kind_id: SQUARES, type: 'square' }]))
      .toBe("Now: an area, by the kind's rule for a square. Your choice will replace it.");
    expect(shapeNowLine('point', 'kinds', [{ kind_id: HERITAGE, type: 'cultural' }]))
      .toBe("Now: a point, by the kind's rule. Your choice will replace it.");
  });

  it("says a curator's choice and a whole's parts as what set it", () => {
    expect(shapeNowLine('point', 'curator', [{ kind_id: SQUARES, type: 'square' }]))
      .toBe('Now: a point, chosen by a curator. Your choice will replace it.');
    expect(shapeNowLine('none', 'parts', []))
      .toBe('Now: shown by its parts, by where its parts lie. Your choice will replace it.');
  });

  it('says an outline of a hectare or more as what set it: the Palaces and Parks of Potsdam (ADR-0239)', () => {
    expect(shapeNowLine('area', 'outline', [{ kind_id: HERITAGE, type: 'cultural' }]))
      .toBe('Now: an area, since its outline covers a hectare or more. Your choice will replace it.');
  });

  it('says a line of its own beside its parts as what set it: the Canal du Midi and its sections (ADR-0255)', () => {
    expect(shapeNowLine('line', 'line', [{ kind_id: HERITAGE, type: 'cultural' }]))
      .toBe('Now: a line, since it holds a line of its own beside its parts. Your choice will replace it.');
  });

  it('says why a World Heritage site with components is fixed', () => {
    expect(shapeNowLine('none', 'components', [{ kind_id: HERITAGE, type: 'cultural' }]))
      .toBe('A World Heritage site with components is always shown by its parts.');
  });
});

describe('an area or a line chosen with nothing to draw', () => {
  it('says the place stays a pin until its outline or line arrives', () => {
    expect(stillAPinLine('area', { outline: false, line: false }))
      .toBe('It holds no outline yet, so it stays a pin until one arrives.');
    expect(stillAPinLine('line', { outline: true, line: false }))
      .toBe('It holds no line yet, so it stays a pin until one arrives.');
    expect(stillAPinLine('area', { outline: true, line: false })).toBeNull();
    expect(stillAPinLine('point', { outline: false, line: false })).toBeNull();
  });
});

describe('PlaceShapeField', () => {
  it('offers the four shapes, each with what it means on the map, and sends the one chosen', () => {
    const onChange = vi.fn();
    render(<PlaceShapeField value="area" onChange={onChange} detail={square} kinds={[{ kind_id: SQUARES, type: 'square' }]} />);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'On the map' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options.map(option => option.textContent)).toEqual([
      'A pointOne pin, at any zoom.',
      'An areaIts outline when close, a pin further out.',
      'A lineIts line when close, a pin further out.',
      'Shown by its partsNo pin of its own. Its parts are drawn, nothing until one is.',
    ]);
    fireEvent.click(options[0]);
    expect(onChange).toHaveBeenCalledWith('point');
  });

  it('is fixed, with its reason, for a World Heritage site with components', () => {
    render(
      <PlaceShapeField
        value="none"
        onChange={vi.fn()}
        detail={{ ...square, shape: 'none', shape_by: 'components' }}
        kinds={[{ kind_id: HERITAGE, type: 'cultural' }]}
      />,
    );
    expect(screen.getByRole('combobox', { name: 'On the map' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('A World Heritage site with components is always shown by its parts.')).toBeInTheDocument();
  });

  it('is fixed, with its own reason, for a work cast more than once: Maman (ADR-0232 decision 4)', () => {
    render(
      <PlaceShapeField
        value="none"
        onChange={vi.fn()}
        detail={{ ...square, shape: 'none', shape_by: 'casts' }}
        kinds={[{ kind_id: 3, type: 'sculpture' }]}
      />,
    );
    expect(screen.getByRole('combobox', { name: 'On the map' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('A work cast more than once is always shown by its casts.')).toBeInTheDocument();
    expect(screen.queryByText(/World Heritage/)).toBeNull();
  });

  it('waits for the place\'s own read', () => {
    render(<PlaceShapeField value="point" onChange={vi.fn()} detail={undefined} kinds={[{ kind_id: SQUARES, type: 'square' }]} />);
    expect(screen.getByRole('combobox', { name: 'On the map' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('says an area with no outline stays a pin', () => {
    render(<PlaceShapeField value="area" onChange={vi.fn()} detail={square} kinds={[{ kind_id: SQUARES, type: 'square' }]} />);
    expect(screen.getByText('It holds no outline yet, so it stays a pin until one arrives.')).toBeInTheDocument();
  });
});
