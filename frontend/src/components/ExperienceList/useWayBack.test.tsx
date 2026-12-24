import { useRef } from 'react';
import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FlatRow } from './utils';
import { useWayBack } from './useWayBack';

const virtualizer = { scrollToIndex: vi.fn() };
const NO_ROWS: FlatRow[] = [];

function List({ openId, listed, elsewhere = false }: { openId: number | null; listed: boolean; elsewhere?: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useWayBack({ openId, rows: NO_ROWS, virtualizer, scrollRef });
  return (
    <>
      {elsewhere && <input aria-label="Search" ref={field => field?.focus()} />}
      <div ref={scrollRef} tabIndex={-1} data-testid="list">
        {listed && <button data-place="7">Belvedere</button>}
      </div>
    </>
  );
}

describe('useWayBack', () => {
  it('puts the keyboard back on the row of the place that was closed', async () => {
    const { rerender, getByRole } = render(<List openId={7} listed />);
    rerender(<List openId={null} listed />);
    await waitFor(() => expect(getByRole('button', { name: 'Belvedere' })).toHaveFocus());
  });

  it('puts it on the list where the map has left the place and its row is gone', async () => {
    const { rerender, getByTestId } = render(<List openId={7} listed />);
    rerender(<List openId={null} listed={false} />);
    await waitFor(() => expect(getByTestId('list')).toHaveFocus());
  });

  it('leaves it where the reader has put it since', async () => {
    const { rerender, getByLabelText } = render(<List openId={7} listed />);
    rerender(<List openId={null} listed={false} elsewhere />);
    await new Promise(resolve => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
    expect(getByLabelText('Search')).toHaveFocus();
  });
});
