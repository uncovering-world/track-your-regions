import { describe, it, expect } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { AnswerButton, AnswerRefusal } from './AnswerButton';

/** Two answers of one card, sharing its busy state as a card hands it to them. */
function Card() {
  const [busy, setBusy] = useState(false);
  return (
    <>
      <AnswerButton busy={busy} onClick={() => setBusy(true)}>Let it in</AnswerButton>
      <AnswerButton busy={busy} onClick={() => setBusy(true)}>Keep it out</AnswerButton>
      <button type="button" onClick={() => setBusy(false)}>settle</button>
    </>
  );
}

describe('AnswerButton', () => {
  it('works on the button pressed, keeps its label, and disables the card’s other answers', () => {
    render(<Card />);
    fireEvent.click(screen.getByRole('button', { name: 'Let it in' }));
    const pressed = screen.getByRole('button', { name: 'Let it in' });
    expect(pressed).toHaveAttribute('aria-busy', 'true');
    expect(pressed).toBeEnabled();
    expect(pressed.querySelector('.MuiCircularProgress-root')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Keep it out' })).toBeDisabled();
  });

  it('lets go of the press once the answer settles, so the next one marks its own button', () => {
    render(<Card />);
    fireEvent.click(screen.getByRole('button', { name: 'Let it in' }));
    fireEvent.click(screen.getByRole('button', { name: 'settle' }));
    expect(screen.getByRole('button', { name: 'Let it in' })).not.toHaveAttribute('aria-busy');
    fireEvent.click(screen.getByRole('button', { name: 'Keep it out' }));
    expect(screen.getByRole('button', { name: 'Keep it out' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Let it in' })).toBeDisabled();
  });
});

describe('AnswerRefusal', () => {
  it('says why in one line, and nothing where the answer was saved', () => {
    const { rerender } = render(<AnswerRefusal reason="You can no longer answer for this region." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved. You can no longer answer for this region.');
    rerender(<AnswerRefusal reason={null} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
