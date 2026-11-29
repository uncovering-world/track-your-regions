import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CriteriaChips } from './CriteriaChips';

describe('CriteriaChips', () => {
  it('names each criterion by its label, never its numeral', () => {
    // Liverpool – Maritime Mercantile City, inscribed under (ii)(iii)(iv).
    render(<CriteriaChips criteria={['(ii)', '(iii)', '(iv)']} />);
    expect(screen.getByText('Exchange of influences')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\([ivx]+\)/);
  });

  it('opens a criterion\'s meaning from the keyboard', async () => {
    render(<CriteriaChips criteria={['(ii)']} />);
    const chip = screen.getByText('Exchange of influences').closest('[tabindex]') as HTMLElement;
    expect(chip).toHaveAttribute('tabindex', '0');
    await act(async () => {
      chip.focus();
      fireEvent.focus(chip);
    });
    expect(await screen.findByRole('tooltip')).toHaveTextContent('An interchange of human values in architecture, technology or planning');
  });

  it('says so where there are none', () => {
    render(<CriteriaChips criteria={[]} />);
    expect(screen.getByText('Not given')).toBeInTheDocument();
  });
});
