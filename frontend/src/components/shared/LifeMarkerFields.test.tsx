/**
 * A curator's correction of a famous person's marker (ADR-0279), in the subject
 * lines of the curation dialog's form, on Giacomo Leopardi's marker in Naples:
 * the run read it as a home, and he died there.
 */

import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/curation', () => ({ searchCommemorationSubjects: vi.fn(async () => []), setPersonPortrait: vi.fn() }));

import type { ExperienceDetail } from '../../api/experiences';
import type { CommemoratedSubjectValue } from './CommemoratesField';
import { isHouseOfALife, marksALife, withLives, type PlaceOfLives } from './LifeMarkerFields';
import { SubjectLinesFields } from './SubjectLinesFields';

const LEOPARDI: CommemoratedSubjectValue = { item: 'Q172599', label: 'Giacomo Leopardi', articleUrl: null };
const READ: CommemoratedSubjectValue = { ...LEOPARDI, acts: ['lived'], near: false };

/** The fields with their lists held as the dialog's form holds them, and the lists as they stand. */
function show({ cut = false, marker = true, house = false, subject = READ, people = [] as PlaceOfLives['people'] } = {}) {
  const held: { lines: Record<'commemorates' | 'depicts', CommemoratedSubjectValue[]> } = { lines: { commemorates: [subject], depicts: [] } };
  function Form() {
    const [lines, setLines] = useState(held.lines);
    held.lines = lines;
    return (
      <SubjectLinesFields
        lines={lines}
        errors={{}}
        onChange={(line, subjects) => setLines(prev => ({ ...prev, [line]: subjects }))}
        showsDepicts
        marker={marker ? { place: { id: 126, regionId: null, people }, house, inscription: { value: 'Qui morì', onChange: vi.fn(), error: false, helperText: undefined }, cut } : undefined}
        disabled={false}
      />
    );
  }
  render(<QueryClientProvider client={new QueryClient()}><Form /></QueryClientProvider>);
  return held;
}

describe('the fields of a famous person\'s marker', () => {
  it('shows the line visitors will read as the boxes are ticked, near only where there is an act', () => {
    const held = show();
    const acts = within(screen.getByRole('group', { name: 'What Giacomo Leopardi did here' }));
    expect(acts.getByLabelText('Lived')).toBeChecked();
    fireEvent.click(acts.getByLabelText('Lived'));
    expect(screen.getByText('Visitors read “A place in the life of Giacomo Leopardi”')).toBeInTheDocument();
    expect(acts.getByLabelText('Near the marker, not at it')).toBeDisabled();
    fireEvent.click(acts.getByLabelText('Died'));
    fireEvent.click(acts.getByLabelText('Near the marker, not at it'));
    expect(screen.getByText('Visitors read “Giacomo Leopardi died near here”')).toBeInTheDocument();
    expect(held.lines.commemorates).toEqual([{ ...LEOPARDI, acts: ['died'], near: true }]);
    // Near nothing, once the last act is unticked.
    fireEvent.click(acts.getByLabelText('Died'));
    expect(held.lines.commemorates).toEqual([{ ...LEOPARDI, acts: [], near: false }]);
  });

  it('is back to what it was once a box is ticked and unticked, so the form sees no change', () => {
    const held = show();
    fireEvent.click(screen.getByLabelText('Was born'));
    expect(held.lines.commemorates).toEqual([{ ...LEOPARDI, acts: ['born', 'lived'], near: false }]);
    fireEvent.click(screen.getByLabelText('Was born'));
    expect(JSON.stringify(held.lines.commemorates)).toBe(JSON.stringify([READ]));
  });

  it('takes the years, says them in the line, and is back to what it was once they are cleared', () => {
    const held = show();
    const [from, until] = [screen.getByLabelText('From year'), screen.getByLabelText('Until year')];
    fireEvent.change(from, { target: { value: '1833' } });
    fireEvent.change(until, { target: { value: '1837' } });
    expect(screen.getByText('Visitors read “Giacomo Leopardi lived here, 1833–1837”')).toBeInTheDocument();
    expect(held.lines.commemorates).toEqual([{ ...READ, fromYear: 1833, untilYear: 1837 }]);
    fireEvent.change(until, { target: { value: '1830' } });
    expect(screen.getByText('The first year is after the last')).toBeInTheDocument();
    // Four digits at the most, and digits alone.
    fireEvent.change(until, { target: { value: '18377' } });
    expect(until).toHaveValue('1830');
    fireEvent.change(from, { target: { value: '' } });
    fireEvent.change(until, { target: { value: 'x' } });
    expect(JSON.stringify(held.lines.commemorates)).toBe(JSON.stringify([READ]));
  });

  it('leaves a person listed with no life said as they were once a year or a box is taken back', () => {
    const held = show({ subject: LEOPARDI });
    const from = screen.getByLabelText('From year');
    fireEvent.change(from, { target: { value: '1833' } });
    expect(held.lines.commemorates).toEqual([{ ...LEOPARDI, acts: [], near: false, fromYear: 1833 }]);
    fireEvent.change(from, { target: { value: '' } });
    expect(JSON.stringify(held.lines.commemorates)).toBe(JSON.stringify([LEOPARDI]));
    expect(screen.getByText('Visitors read “Commemorates: Giacomo Leopardi”')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Died'));
    fireEvent.click(screen.getByLabelText('Died'));
    expect(JSON.stringify(held.lines.commemorates)).toBe(JSON.stringify([LEOPARDI]));
  });

  it('says where the map cut the inscription, and only there', () => {
    show({ cut: true });
    expect(screen.getByText('Cut at 255 characters by OpenStreetMap: type the rest from a photo of the marker')).toBeInTheDocument();
  });

  it('leaves what the person did behind when they move to what the work depicts', () => {
    const held = show();
    expect(screen.getByText('What the marker says, in its own language')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Move Giacomo Leopardi to Depicts' }));
    expect(held.lines).toEqual({ commemorates: [], depicts: [LEOPARDI] });
    // Moved back, he joins as one whose life it marks, never as one it commemorates.
    fireEvent.click(screen.getByRole('button', { name: 'Move Giacomo Leopardi to Commemorates' }));
    expect(held.lines).toEqual({ commemorates: [{ ...LEOPARDI, acts: [], near: false }], depicts: [] });
    expect(screen.getByText('Visitors read “A place in the life of Giacomo Leopardi”')).toBeInTheDocument();
  });

  it('asks of a house the same acts and years, and of no inscription (ADR-0293)', () => {
    const held = show({ house: true });
    expect(screen.queryByLabelText('Inscription')).toBeNull();
    fireEvent.click(screen.getByLabelText('Was born'));
    fireEvent.click(screen.getByLabelText('Near the house, not at it'));
    expect(held.lines.commemorates).toEqual([{ ...LEOPARDI, acts: ['born', 'lived'], near: true }]);
  });

  it('shows the portrait of each person whose life the place was part of, and of nobody only listed or just added', () => {
    const people = [
      { qid: LEOPARDI.item, label: LEOPARDI.label, acts: ['lived'], near: false }, { qid: 'Q361', label: 'World War I' },
    ] as unknown as PlaceOfLives['people'];
    show({ people });
    expect(screen.getByRole('group', { name: 'Portrait of Giacomo Leopardi' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Change portrait' })).toHaveLength(1);
  });

  it('asks for no portrait of a person the place does not hold yet', () => {
    show();
    expect(screen.getByRole('group', { name: 'What Giacomo Leopardi did here' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change portrait' })).toBeNull();
  });

  it('is not asked on any other place', () => {
    show({ marker: false });
    expect(screen.queryByLabelText('Inscription')).toBeNull();
    expect(screen.queryByLabelText('Lived')).toBeNull();
  });
});

describe('withLives', () => {
  it('gives a person added to a marker a place in their life, and leaves the listed as they were', () => {
    const ada = { item: 'Q7259', label: 'Ada Lovelace', articleUrl: null };
    const war = { item: 'Q361', label: 'World War I', articleUrl: null };
    expect(withLives([war], [war, ada])).toEqual([war, { ...ada, acts: [], near: false }]);
  });
});

describe('marksALife', () => {
  const details = (over: object) => ({ commemorates: [], metadata: null, ...over }) as Pick<ExperienceDetail, 'commemorates' | 'metadata'>;

  it('knows a marker by its source, by what its card says, or by its inscription', () => {
    expect(marksALife([{ source_id: 14 }], undefined)).toBe(true);
    expect(marksALife([{ source_id: 6 }], details({ metadata: { inscription: 'Qui morì' } }))).toBe(true);
    expect(marksALife([], details({ commemorates: [{ qid: 'Q172599', label: 'Giacomo Leopardi', article_url: null, role: null, acts: [] }] }))).toBe(true);
    expect(marksALife([{ source_id: 6 }], details({}))).toBe(false);
  });

  it('knows a famous person\'s house, which has no inscription to correct, and corrects one a marker became as the marker', () => {
    const kinds = [{ source_id: 6 }, { source_id: 15 }];
    expect(marksALife(kinds, undefined)).toBe(true);
    expect(isHouseOfALife(kinds, details({}))).toBe(true);
    expect(isHouseOfALife(kinds, details({ metadata: { inscription: 'Ernest Hemingway lived here' } }))).toBe(false);
    expect(isHouseOfALife([{ source_id: 14 }], details({}))).toBe(false);
  });
});
