import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MakersField, makerValues, tidyMakers, type MakerValue } from './MakersField';

// The Thinker (Q18003128) as Wikidata gives it: Rodin (Q30755) and the Hébrard foundry (Q3075740) both its "creators".
const RODIN: MakerValue = { item: 'Q30755', label: 'Auguste Rodin', role: 'creator' };
const HEBRARD: MakerValue = { item: 'Q3075740', label: 'Fonderie Hébrard', role: 'creator' };

describe('MakersField', () => {
  it('offers each role with its hint, and sets the one picked (#2651)', () => {
    const onChange = vi.fn();
    render(<MakersField makers={[RODIN, HEBRARD]} read={[RODIN, HEBRARD]} onChange={onChange} />);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Maker 2: role' }));
    const menu = within(screen.getByRole('listbox'));
    expect(menu.getByText('The person who worked out how it stands up: its frame and its metal.')).toBeInTheDocument();
    fireEvent.click(menu.getByText('Cast by'));
    expect(onChange).toHaveBeenCalledWith([RODIN, { ...HEBRARD, role: 'cast_by' }]);
  });

  it('keeps a maker\'s item only while its name is the one read', () => {
    const onChange = vi.fn();
    render(<MakersField makers={[RODIN]} read={[RODIN]} onChange={onChange} />);
    const name = screen.getByRole('textbox', { name: 'Maker 1: name' });
    fireEvent.change(name, { target: { value: 'Auguste Rodin ' } });
    expect(onChange).toHaveBeenLastCalledWith([{ ...RODIN, label: 'Auguste Rodin ' }]);
    fireEvent.change(name, { target: { value: 'François-Auguste-René Rodin' } });
    expect(onChange).toHaveBeenLastCalledWith([{ label: 'François-Auguste-René Rodin', role: 'creator' }]);
  });

  it('gives the item back when the name read is typed back', () => {
    const onChange = vi.fn();
    // The row as it stands after a slip: the name typed over, the item gone with it.
    render(<MakersField makers={[{ label: 'Auguste Rodi', role: 'creator' }]} read={[RODIN]} onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Maker 1: name' }), { target: { value: 'Auguste Rodin' } });
    expect(onChange).toHaveBeenLastCalledWith([RODIN]);
  });

  it('sets and clears the mark of a maker held by attribution, and keeps it through a new name and role (ADR-0320)', () => {
    const onChange = vi.fn();
    const doubted: MakerValue = { ...HEBRARD, attributed: true };
    render(<MakersField makers={[RODIN, doubted]} read={[RODIN, doubted]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Auguste Rodin: attributed' }));
    expect(onChange).toHaveBeenLastCalledWith([{ ...RODIN, attributed: true }, doubted]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Fonderie Hébrard: attributed' }));
    expect(onChange).toHaveBeenLastCalledWith([RODIN, HEBRARD]);
    expect(onChange.mock.lastCall![0][1]).not.toHaveProperty('attributed');
    fireEvent.change(screen.getByRole('textbox', { name: 'Maker 2: name' }), { target: { value: 'Hébrard' } });
    expect(onChange).toHaveBeenLastCalledWith([RODIN, { label: 'Hébrard', role: 'creator', attributed: true }]);
  });

  it('adds an empty row and takes a row off', () => {
    const onChange = vi.fn();
    render(<MakersField makers={[RODIN, HEBRARD]} read={[RODIN, HEBRARD]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a maker' }));
    expect(onChange).toHaveBeenLastCalledWith([RODIN, HEBRARD, { label: '', role: 'creator' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Fonderie Hébrard' }));
    expect(onChange).toHaveBeenLastCalledWith([RODIN]);
  });
});

describe('makerValues', () => {
  it('carries the mark of a maker held by attribution alone (ADR-0320)', () => {
    const read = { qid: null, label: 'Sōami', role: 'architect' as const, article_url: null };
    expect(makerValues([{ ...read, attributed: true }, { ...read, attributed: false }]))
      .toStrictEqual([{ label: 'Sōami', role: 'architect', attributed: true }, { label: 'Sōami', role: 'architect' }]);
  });
});

describe('tidyMakers', () => {
  it('sends each name as it is stored, and no row left without one', () => {
    expect(tidyMakers([{ ...RODIN, label: ' Auguste  Rodin' }, { label: '  ', role: 'architect' }])).toEqual([RODIN]);
  });
});
