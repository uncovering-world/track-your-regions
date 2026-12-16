/**
 * A place's answers in the crowded-city window (#3084): a refusal's words stay
 * with the place they were typed for. A card that moves on to another place of
 * the same group keeps its buttons where they stand, so the refusal's list and
 * its "Other…" words must go with the place they were opened on.
 */

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AnswerButtons } from './AnswerButtons';
import { LEIPZIGER_PLATZ, squarePlace } from './crowdingFixtures';

const LEIPZIGER = squarePlace({ membershipId: LEIPZIGER_PLATZ, name: 'Leipziger Platz', standing: 'shadowed', crowded: true });
const BEBELPLATZ = squarePlace({ membershipId: 5, name: 'Bebelplatz' });

describe("a refusal's words, on a card that moves to another place", () => {
  it('drops the words typed for one place when the card moves to the next, and stages nothing on it', () => {
    const onAnswer = vi.fn();
    const { rerender } = render(<AnswerButtons place={LEIPZIGER} staging={new Map()} onAnswer={onAnswer} />);
    fireEvent.click(screen.getByRole('button', { name: /Take out/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Other/ }));
    fireEvent.change(screen.getByLabelText('A few words'), { target: { value: 'A car park since 2001' } });

    // The card moves on to Bebelplatz while the words for Leipziger Platz are still open.
    rerender(<AnswerButtons place={BEBELPLATZ} staging={new Map()} onAnswer={onAnswer} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByDisplayValue('A car park since 2001')).toBeNull();
    expect(onAnswer).not.toHaveBeenCalled();
  });
});
