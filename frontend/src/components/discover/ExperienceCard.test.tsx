/**
 * A Discover card (#2120): its name is a control a keyboard reaches and
 * opens the place with, and a whole visited at one of its places is drawn
 * visited, its count beside it (ADR-0206).
 */

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Experience } from '../../api/experiences';
import { ExperienceCard } from './ExperienceCard';

const arc = {
  id: 1093, name: 'Struve Geodetic Arc', kind_id: 1, kind_name: 'World Heritage Sites', type: 'cultural',
  location_count: 34, leaf_count: 34, kinds: [], cast_group: false, has_parts: true, treasure_count: 0, finds_count: 0,
  image_url: null, subtitle: null,
} as unknown as Experience;

describe('a Discover card', () => {
  it('opens the place from its name, a button the keyboard reaches', () => {
    const open = vi.fn();
    render(<ExperienceCard experience={arc} isVisited={false} onClick={open} showCheckbox />);

    const name = screen.getByRole('button', { name: 'Struve Geodetic Arc' });
    name.focus();
    expect(document.activeElement).toBe(name);
    fireEvent.click(name);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('shows a whole visited after one of its places by its mark, drawn visited beside its count', () => {
    render(<ExperienceCard experience={arc} isVisited progress={{ visited: 1, total: 34 }} onClick={() => {}} showCheckbox />);

    expect(screen.getByRole('img', { name: 'Visited' })).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(getComputedStyle(screen.getByText('Struve Geodetic Arc')).textDecoration).toContain('line-through');
    expect(screen.getByText('1 of 34')).toBeTruthy();
  });

  it('shows a whole not visited by an empty ring', () => {
    render(<ExperienceCard experience={arc} isVisited={false} onClick={() => {}} showCheckbox />);
    expect(screen.getByRole('img', { name: 'Not visited' })).toBeTruthy();
  });
});

describe("a Discover card's checkbox while a visit write is on its way", () => {
  it('waits for it', () => {
    const museum = { ...arc, id: 1581, name: 'Maman', has_parts: false, location_count: 1 } as unknown as Experience;
    render(<ExperienceCard experience={museum} isVisited={false} onClick={() => {}} showCheckbox visitDisabled />);
    expect(screen.getByRole('checkbox')).toBeDisabled();
  });
});

describe("a Discover card's count (ADR-0206)", () => {
  it("reads the count Map mode's row reads: the Struve Arc after one station", () => {
    render(<ExperienceCard experience={arc} isVisited progress={{ visited: 1, total: 34 }} onClick={() => {}} showCheckbox />);
    expect(screen.getByText('1 of 34')).toBeTruthy();
    expect(screen.queryByText('34')).toBeNull();
  });

  it('reads 0 of N where the traveller has not been, and N places to a visitor signed out', () => {
    const { unmount } = render(<ExperienceCard experience={arc} isVisited={false} onClick={() => {}} showCheckbox />);
    expect(screen.getByText('0 of 34')).toBeTruthy();
    unmount();
    render(<ExperienceCard experience={arc} isVisited={false} onClick={() => {}} showCheckbox={false} />);
    expect(screen.getByText('34 places')).toBeTruthy();
  });
});

describe("a famous person's marker on a Discover card (ADR-0277)", () => {
  it('says that the person is known worldwide', () => {
    const plaque = {
      ...arc, id: 90, name: 'Ada Lovelace: lived here', kind_id: 11, type: 'residence', has_parts: false, location_count: 1, person_known_worldwide: true,
    } as unknown as Experience;
    render(<ExperienceCard experience={plaque} isVisited={false} onClick={() => {}} showCheckbox />);
    expect(screen.getByText('Person known worldwide')).toBeTruthy();
  });
});

describe("a place with a name of its own in Famous people's places (ADR-0281)", () => {
  it('is called what happened there on that kind\'s card, and its own name on another\'s', () => {
    const manor = {
      ...arc, id: 91, name: 'Woolsthorpe Manor', kind_id: 11, type: 'birthplace', has_parts: false, location_count: 1,
      kinds: [{ kind_id: 6 }, { kind_id: 11, place_name: 'Isaac Newton: born here (Woolsthorpe Manor)' }],
    } as unknown as Experience;
    const { unmount } = render(<ExperienceCard experience={manor} isVisited={false} onClick={() => {}} showCheckbox />);
    // jsdom draws a `strong` as a block, which puts a space after it in the name it computes.
    expect(screen.getByRole('button', { name: /^Isaac Newton ?: born here \(Woolsthorpe Manor\)$/ })).toBeTruthy();
    unmount();
    render(<ExperienceCard experience={{ ...manor, kind_id: 6 }} isVisited={false} onClick={() => {}} showCheckbox />);
    expect(screen.getByRole('button', { name: 'Woolsthorpe Manor' })).toBeTruthy();
  });
});
