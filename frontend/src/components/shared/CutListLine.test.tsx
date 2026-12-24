import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CutListLine } from './CutListLine';

describe('CutListLine', () => {
  it('says how much of the region the list holds where the read was cut', () => {
    render(<CutListLine shown={5000} total={8625} />);
    expect(screen.getByText(/the best known 5.000 of 8.625 places/)).toBeInTheDocument();
  });

  it('sends the reader nearer where the map reads the rest', () => {
    const { rerender } = render(<CutListLine shown={5000} total={8625} zoomReads />);
    expect(screen.getByText(/places\. Zoom in or choose one kind to see the rest/)).toBeInTheDocument();
    rerender(<CutListLine shown={5000} total={8625} />);
    expect(screen.getByText(/places\. Choose one kind or a smaller region to see the rest/)).toBeInTheDocument();
  });

  it('offers no choice of a kind to a list that is of one already', () => {
    const { rerender } = render(<CutListLine shown={5000} total={8625} zoomReads kindChosen />);
    expect(screen.getByText(/places\. Zoom in to see the rest/)).toBeInTheDocument();
    rerender(<CutListLine shown={5000} total={8625} kindChosen />);
    expect(screen.getByText(/places\. Choose a smaller region to see the rest/)).toBeInTheDocument();
  });

  it('says that the rest of the kind did not load, and asks for it again', () => {
    const retry = vi.fn();
    render(<CutListLine shown={5000} total={8625} zoomReads kindChosen retry={retry} />);
    expect(screen.getByText(/The rest did not load/)).toBeInTheDocument();
    expect(screen.queryByText(/Zoom in/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('draws nothing under a whole list, and none while nothing has arrived', () => {
    const { container, rerender } = render(<CutListLine shown={474} total={474} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CutListLine shown={0} total={8625} />);
    expect(container).toBeEmptyDOMElement();
  });
});
