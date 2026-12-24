import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { WorldLayerState } from './useWorldLayer';
import { WorldLayerControls } from './WorldLayerControls';

const world = (over: Partial<WorldLayerState> = {}): WorldLayerState => ({
  active: true, hidden: false, hide: vi.fn(), kindId: null, setKind: vi.fn(), kindNameOf: () => null,
  kinds: [{ id: 5, name: 'Archaeology', display_priority: 5, experience_count: '1010' }] as WorldLayerState['kinds'],
  ...over,
});

const open = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const choice = (name: RegExp) => screen.getByRole('menuitemcheckbox', { name });

describe('WorldLayerControls', () => {
  it('offers no places beside the kinds, and hides them (#3101)', () => {
    const state = world();
    render(<WorldLayerControls world={state} />);
    open('All kinds of places');
    expect(choice(/No places/)).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(choice(/No places/));
    expect(state.hide).toHaveBeenCalledOnce();
  });

  it('says that no places are shown, and brings every kind back', () => {
    const state = world({ hidden: true });
    render(<WorldLayerControls world={state} />);
    open('No places');
    expect(choice(/No places/)).toHaveAttribute('aria-checked', 'true');
    expect(choice(/All kinds of places/)).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(choice(/All kinds of places/));
    expect(state.setKind).toHaveBeenCalledWith(null);
  });
});
