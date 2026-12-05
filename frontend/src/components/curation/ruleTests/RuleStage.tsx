/** One step of the decision, with its outcome always visible and all of its measured figures foldable underneath. */
import { useState, type ReactNode } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';

export function RuleStage({ title, outcome, children }: { title: string; outcome: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <Box sx={{ mt: 1.5, borderLeft: 2, borderColor: 'divider', pl: 1.5 }}>
      <ButtonBase onClick={() => setOpen(value => !value)} aria-expanded={open}
        aria-label={`${open ? 'Hide' : 'Show'} ${title.toLowerCase()} figures`}
        sx={{ display: 'flex', width: '100%', justifyContent: 'flex-start', textAlign: 'left', gap: 1, py: 0.5 }}>
        <Box component="span" aria-hidden sx={{ color: 'primary.main' }}>{open ? '▾' : '▸'}</Box>
        <Typography component="span" sx={{ fontSize: 13, fontWeight: 700 }}>{title}</Typography>
        <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary', ml: 'auto' }}>{outcome}</Typography>
      </ButtonBase>
      {open && <Box sx={{ pt: 0.5 }}>{children}</Box>}
    </Box>
  );
}
