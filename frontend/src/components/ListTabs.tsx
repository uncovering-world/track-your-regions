import type { KeyboardEvent } from 'react';
import { Box, ButtonBase } from '@mui/material';
import type { PanelTab } from './panelTabs';

interface ListTabsProps {
  /** What the row is a choice of, for a reader who does not see it. */
  label: string;
  tabs: ReadonlyArray<{ value: PanelTab; label: string }>;
  value: PanelTab;
  onChange: (value: PanelTab) => void;
  /** Heads the ids of the tabs, `<id>-<value>`, and of the list they open, `<id>-list`. */
  id: string;
}

/** Where a key moves in a row of tabs: the arrows go round, Home and End to its ends. */
function movedTo(key: string, from: number, count: number): number | null {
  if (key === 'ArrowRight') return (from + 1) % count;
  if (key === 'ArrowLeft') return (from + count - 1) % count;
  if (key === 'Home') return 0;
  return key === 'End' ? count - 1 : null;
}

/**
 * The row that chooses which of a region's lists the panel shows. The app's own and not MUI's `Tabs`:
 * the panel is in the first load of the map, and that component brings 4 kB for a row that scrolls, which this one never does.
 * The keys are the tab pattern's (https://www.w3.org/WAI/ARIA/apg/patterns/tabs/): one stop for Tab, the arrows inside.
 */
export function ListTabs({ label, tabs, value, onChange, id }: ListTabsProps) {
  const move = (event: KeyboardEvent<HTMLElement>) => {
    const to = movedTo(event.key, tabs.findIndex(tab => tab.value === value), tabs.length);
    if (to === null) return;
    event.preventDefault();
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
    onChange(tabs[to].value);
  };

  return (
    <Box role="tablist" aria-label={label} onKeyDown={move} sx={{ display: 'flex', flexShrink: 0, px: { xs: 0.5, sm: 1.5 }, borderBottom: 1, borderColor: 'divider' }}>
      {tabs.map(tab => {
        const chosen = tab.value === value;
        return (
          <ButtonBase
            key={tab.value}
            role="tab"
            id={`${id}-${tab.value}`}
            aria-selected={chosen}
            aria-controls={`${id}-list`}
            tabIndex={chosen ? 0 : -1}
            onClick={() => onChange(tab.value)}
            sx={{
              minHeight: 44, px: 1.5, whiteSpace: 'nowrap', typography: 'button', fontSize: '1rem', textTransform: 'none',
              color: chosen ? 'primary.main' : 'text.secondary',
              boxShadow: theme => (chosen ? `inset 0 -2px ${theme.palette.primary.main}` : 'none'),
            }}
          >
            {tab.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}
