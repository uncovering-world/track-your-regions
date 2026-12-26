import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CutListLine } from './CutListLine';

describe('CutListLine', () => {
  it('says how much of the region the list holds where the read was cut', () => {
    render(<CutListLine shown={5000} total={8625} />);
    expect(screen.getByText(/the best known 5.000 of 8.625 places/)).toBeInTheDocument();
  });

  it('sends the reader nearer where the map reads the rest', () => {
    const { rerender } = render(<CutListLine shown={5000} total={8625} zoomReads />);
    expect(screen.getByText(/places\. Zoom in or choose a smaller region to see the rest/)).toBeInTheDocument();
    rerender(<CutListLine shown={5000} total={8625} />);
    expect(screen.getByText(/places\. Choose a smaller region to see the rest/)).toBeInTheDocument();
  });

  it('draws nothing under a whole list, and none while nothing has arrived', () => {
    const { container, rerender } = render(<CutListLine shown={474} total={474} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CutListLine shown={0} total={8625} />);
    expect(container).toBeEmptyDOMElement();
  });
});
