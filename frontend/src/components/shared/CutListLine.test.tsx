import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CutListLine } from './CutListLine';

describe('CutListLine', () => {
  it('says how much of the region the list holds where the read was cut', () => {
    render(<CutListLine shown={5000} total={8625} />);
    expect(screen.getByText(/ends at 5.000 of 8.625 places, in name order/)).toBeInTheDocument();
  });

  it('draws nothing under a whole list, and none while nothing has arrived', () => {
    const { container, rerender } = render(<CutListLine shown={474} total={474} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CutListLine shown={0} total={8625} />);
    expect(container).toBeEmptyDOMElement();
  });
});
