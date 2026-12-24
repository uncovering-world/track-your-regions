import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { KnownWorldwideChip } from './KnownWorldwideChip';

const MEANING = 'Names one of the 500 people read about in nearly every part of the world';

/** Ada Lovelace's plaque, as its row in Famous people's places says it. */
const ADA = { kind_id: 11, person_known_worldwide: true as const };

describe('KnownWorldwideChip', () => {
  it('says in words that the person is known worldwide', () => {
    render(<KnownWorldwideChip place={ADA} on="row" />);
    expect(screen.getByText('Person known worldwide')).toBeTruthy();
  });

  it('says what that means to a reader who reaches it by keyboard on a card', async () => {
    render(<KnownWorldwideChip place={ADA} on="card" />);
    const chip = screen.getByText('Person known worldwide').closest('.MuiChip-root') as HTMLElement;
    expect(chip.tabIndex).toBe(0);
    await act(async () => { chip.focus(); fireEvent.mouseOver(chip); });
    expect((await screen.findByRole('tooltip')).textContent).toBe(MEANING);
  });

  it('draws nothing where the row says nothing of it, a local person\'s marker\'s included', () => {
    const { container } = render(
      <>
        <KnownWorldwideChip place={{ kind_id: 11 }} on="row" />
        <KnownWorldwideChip place={{ kind_id: 11 }} on="card" />
      </>,
    );
    expect(container.textContent).toBe('');
  });

  it('draws nothing on the row of a place\'s other kind: Casa Azul among the art museums', () => {
    const { container } = render(<KnownWorldwideChip place={{ ...ADA, kind_id: 1 }} on="row" />);
    expect(container.textContent).toBe('');
  });
});
