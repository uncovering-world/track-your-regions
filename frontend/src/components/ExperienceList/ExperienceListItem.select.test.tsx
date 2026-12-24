/**
 * A place's name can be selected in its row without opening the place (#1190).
 *
 * A click that ends a selection is still a click on the row, so dragging across
 * "Groeningemuseum" would open its page in the same gesture. The row does
 * nothing when the click ends a selection inside it, and the button at its end
 * is its named way in.
 */

import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HoverProvider } from '../../hooks/useHoverContext';
import type { Experience } from '../../api/experiences';
import { ExperienceListItem } from './ExperienceListItem';

/** Groeningemuseum in Bruges, as the region list carries it. */
const groeningemuseum = {
  id: 6237, name: 'Groeningemuseum', kind_id: 2, type: 'museum', location_count: 1, kinds: [],
} as unknown as Experience;

function renderRow(more: Partial<ComponentProps<typeof ExperienceListItem>> = {}) {
  const onClick = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HoverProvider>
        <ExperienceListItem
          experience={groeningemuseum}
          locations={[]}
          visitedStatus="not_visited"
          showCheckbox={false}
          isLoading={false}
          onHover={() => {}}
          onLeave={() => {}}
          onClick={onClick}
          onTogglePlace={() => {}}
          {...more}
        />
      </HoverProvider>
    </QueryClientProvider>,
  );
  return { onClick };
}

afterEach(() => window.getSelection()?.removeAllRanges());

describe('the row of a place', () => {
  it('opens nothing when a drag selected the name', () => {
    const { onClick } = renderRow();
    const title = screen.getByText('Groeningemuseum');
    const range = document.createRange();
    range.selectNodeContents(title);
    window.getSelection()!.addRange(range);

    fireEvent.click(title);

    expect(window.getSelection()!.toString()).toBe('Groeningemuseum');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('opens the place on a plain click', () => {
    const { onClick } = renderRow();

    fireEvent.click(screen.getByText('Groeningemuseum'));

    expect(onClick).toHaveBeenCalledWith(groeningemuseum);
  });

  it('opens it with a selection elsewhere on the page', () => {
    const { onClick } = renderRow();
    const elsewhere = document.body.appendChild(document.createElement('p'));
    elsewhere.textContent = 'Dijver 12';
    const range = document.createRange();
    range.selectNodeContents(elsewhere);
    window.getSelection()!.addRange(range);

    fireEvent.click(screen.getByText('Groeningemuseum'));

    expect(onClick).toHaveBeenCalledTimes(1);
    elsewhere.remove();
  });

  it('holds a button named by the place, which opens it', () => {
    const { onClick } = renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Open Groeningemuseum' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("the name of a row in Famous people's places (ADR-0281)", () => {
  /** The house museum Newton was born in, on its row in that kind. */
  const manor = {
    ...groeningemuseum, id: 91, name: 'Woolsthorpe Manor', kind_id: 11, type: 'birthplace',
    kinds: [{ kind_id: 6 }, { kind_id: 11, place_name: 'Isaac Newton: born here (Woolsthorpe Manor)' }],
  } as unknown as Experience;

  it('is what happened there, with its own name in brackets', () => {
    renderRow({ experience: manor });
    // The person in bold, and the whole title as it reads (`PlaceTitle`).
    expect(screen.getByText('Isaac Newton', { selector: 'strong' }).parentElement).toHaveTextContent('Isaac Newton: born here (Woolsthorpe Manor)');
    expect(screen.getByRole('button', { name: 'Open Isaac Newton: born here (Woolsthorpe Manor)' })).toBeTruthy();
  });

  it.each([
    ['on its row in another kind', { experience: { ...manor, kind_id: 6 } }],
    ["among a curator's rejected places", { experience: manor, isRejected: true }],
  ])('is its own name %s', (_where, more) => {
    renderRow(more);
    expect(screen.getByText('Woolsthorpe Manor')).toBeTruthy();
  });
});
