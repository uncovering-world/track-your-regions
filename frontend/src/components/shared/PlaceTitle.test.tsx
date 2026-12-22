import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PlaceTitle, PlaceTitleLine } from './PlaceTitle';

const bold = (container: HTMLElement) => [...container.querySelectorAll('strong')].map(el => el.textContent);

describe("a place's title (ADR-0289)", () => {
  it.each([
    ['Ada Lovelace: lived here', ['Ada Lovelace']],
    ['Paul Cézanne and Paul Signac: lived and worked here', ['Paul Cézanne', 'Paul Signac']],
    ['A: born here; B: lived near here', ['A', 'B']],
    ['Isaac Newton: born here (Woolsthorpe Manor)', ['Isaac Newton']],
    // A name of the place's own, one a curator wrote, and one stored before the next run.
    ['Woolsthorpe Manor', []],
    ['The house at the Minute', []],
    ['Where Ada Lovelace lived', []],
  ])('sets the people of "%s" in bold and keeps its words', (name, people) => {
    const { container } = render(<PlaceTitle name={name} />);
    expect(bold(container)).toEqual(people);
    expect(container.textContent).toBe(name);
  });

  it('gives a title that starts with a person a second line, and cuts any other name at one', () => {
    render(<><PlaceTitleLine name="Franz Kafka: lived here" data-testid="life" /><PlaceTitleLine name="Kafka Museum" data-testid="own" /></>);
    expect(getComputedStyle(screen.getByTestId('own')).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(screen.getByTestId('life')).whiteSpace).toBe('normal');
  });
});
