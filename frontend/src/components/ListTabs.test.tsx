import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PanelTab } from './panelTabs';
import { ListTabs } from './ListTabs';

const TABS = [{ value: 'regions', label: 'Regions' }, { value: 'places', label: 'Places (12)' }] as const;

function Row({ start }: { start: PanelTab }) {
  const [tab, setTab] = useState(start);
  return <ListTabs label="What to list of Austria" tabs={TABS} value={tab} onChange={setTab} id="p" />;
}

const chosen = () => screen.getByRole('tab', { selected: true });

describe('ListTabs', () => {
  it('names the row and the list each tab opens', () => {
    render(<Row start="regions" />);

    expect(screen.getByRole('tablist', { name: 'What to list of Austria' })).toBeInTheDocument();
    expect(chosen()).toHaveAttribute('id', 'p-regions');
    expect(screen.getAllByRole('tab').map(tab => tab.getAttribute('aria-controls'))).toEqual(['p-list', 'p-list']);
  });

  it('opens a list by a press', () => {
    render(<Row start="regions" />);

    fireEvent.click(screen.getByRole('tab', { name: 'Places (12)' }));

    expect(chosen()).toHaveAccessibleName('Places (12)');
  });

  it('is one stop for the Tab key, and the arrows go round inside it', () => {
    render(<Row start="regions" />);
    expect(screen.getAllByRole('tab').map(tab => tab.tabIndex)).toEqual([0, -1]);
    chosen().focus();

    fireEvent.keyDown(chosen(), { key: 'ArrowLeft' });
    expect(chosen()).toHaveAccessibleName('Places (12)');
    expect(chosen()).toHaveFocus();
    expect(screen.getAllByRole('tab').map(tab => tab.tabIndex)).toEqual([-1, 0]);

    fireEvent.keyDown(chosen(), { key: 'ArrowRight' });
    expect(chosen()).toHaveAccessibleName('Regions');
    fireEvent.keyDown(chosen(), { key: 'End' });
    expect(chosen()).toHaveFocus();
    expect(chosen()).toHaveAccessibleName('Places (12)');
    fireEvent.keyDown(chosen(), { key: 'Home' });
    expect(chosen()).toHaveAccessibleName('Regions');
  });

  it('leaves every other key to the page', () => {
    render(<Row start="regions" />);

    expect(fireEvent.keyDown(chosen(), { key: 'ArrowDown' })).toBe(true);
    expect(chosen()).toHaveAccessibleName('Regions');
  });
});
