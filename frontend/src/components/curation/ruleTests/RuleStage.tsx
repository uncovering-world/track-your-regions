/** One step of the decision, with its outcome always visible and all of its measured figures foldable underneath. */
import { useId, useState, type ReactNode } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';

export function RuleStage({ title, outcome, children, expanded, onToggle, description }: {
  title: string; outcome: string; children: ReactNode;
  expanded?: boolean; onToggle?: () => void; description?: string;
}) {
  const [localOpen, setOpen] = useState(true);
  const open = expanded ?? localOpen;
  const describedBy = useId();
  return (
    <Box sx={{ mt: 1.5, borderLeft: 2, borderColor: 'divider', pl: 1.5 }}>
      <ButtonBase onClick={onToggle ?? (() => setOpen(value => !value))} aria-expanded={open}
        aria-label={`${open ? 'Hide' : 'Show'} ${title.toLowerCase()} figures: ${outcome}`}
        aria-describedby={description ? describedBy : undefined}
        sx={{ display: 'flex', width: '100%', justifyContent: 'flex-start', textAlign: 'left', gap: 1, py: 0.5 }}>
        <Box component="span" aria-hidden sx={{ color: 'primary.main' }}>{open ? '▾' : '▸'}</Box>
        <Box component="span" sx={{ minWidth: 0 }}>
          <Typography component="span" sx={{ fontSize: 13, fontWeight: 700 }}>{title}</Typography>
          {description && <Typography id={describedBy} component="span" sx={{ display: 'block', fontSize: 12, color: 'text.secondary' }}>{description}</Typography>}
        </Box>
        <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary', ml: 'auto' }}>{outcome}</Typography>
      </ButtonBase>
      {open && <Box sx={{ pt: 0.5 }}>{children}</Box>}
    </Box>
  );
}
