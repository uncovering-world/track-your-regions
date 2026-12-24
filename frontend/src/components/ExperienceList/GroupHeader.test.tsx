/**
 * What an open group offers to narrow by: its types (#589), and people known worldwide (#3361).
 */

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GroupHeader } from './GroupHeader';

const italy = { kindName: 'World Heritage Sites', experiences: new Array(61).fill({}) } as never;
const types = [{ type: 'cultural', count: 55 }, { type: 'natural', count: 6 }];

function renderHeader(expanded: boolean, type: string | null = null, worldwide: number | null = null, only = false) {
  const onNarrow = vi.fn();
  render(
    <GroupHeader group={italy} expanded={expanded} onToggle={() => {}} regionTotal={null} canAdd={false}
      onAdd={() => {}} offer={{ types, size: 61, worldwide, total: 61, active: { type, worldwide: only } }} onNarrow={onNarrow} kindId={1} />,
  );
  return { onNarrow };
}

describe('GroupHeader', () => {
  it('offers the types of an open group, with all of it first', () => {
    const { onNarrow } = renderHeader(true);
    const group = screen.getByRole('group', { name: 'Narrow World Heritage Sites' });
    expect(group).toHaveTextContent('All 61');
    fireEvent.click(screen.getByRole('button', { name: /Natural 6/ }));
    expect(onNarrow).toHaveBeenCalledWith({ type: 'natural', worldwide: false });
  });

  it('takes the chosen type back on a second press', () => {
    const { onNarrow } = renderHeader(true, 'natural');
    fireEvent.click(screen.getByRole('button', { name: /Natural 6/ }));
    expect(onNarrow).toHaveBeenCalledWith({ type: null, worldwide: false });
  });

  it('leaves only people known worldwide on a tick, and everybody again on the next', () => {
    const { onNarrow } = renderHeader(true, null, 13);
    const box = screen.getByRole('checkbox', { name: 'Only places of people known worldwide (13 of 61)' });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(onNarrow).toHaveBeenCalledWith({ type: null, worldwide: true });
  });

  it('keeps the chosen type beside the tick', () => {
    const { onNarrow } = renderHeader(true, 'natural', 13);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onNarrow).toHaveBeenCalledWith({ type: 'natural', worldwide: true });
  });

  it('takes the tick back', () => {
    const { onNarrow } = renderHeader(true, null, 13, true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only places of people known worldwide (13 of 61)' }));
    expect(onNarrow).toHaveBeenCalledWith({ type: null, worldwide: false });
  });

  it('offers no switch where it would change nothing', () => {
    renderHeader(true);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('offers no chips on a closed group', () => {
    renderHeader(false);
    expect(screen.queryByRole('group')).toBeNull();
  });
});
