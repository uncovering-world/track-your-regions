/** The kinds a place's works are listed by (#1263): a chip per kind of the place, over the works. */

import { Box, Chip } from '@mui/material';
import type { KindChip } from '../../utils/worksByKind';

/**
 * A chip per kind: a chosen one says how many works it holds, another how many
 * it would add: "Archaeology +7" on the Louvre with only Art Museums chosen.
 */
export function WorkKindChips({ chips, onToggle }: {
  chips: KindChip[];
  onToggle: (kindId: number) => void;
}) {
  return (
    <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mb: 1 }}>
      {chips.map(chip => {
        const label = chip.selected ? `${chip.kind.kind_name} · ${chip.count}` : `${chip.kind.kind_name} +${chip.adds}`;
        return (
          <Chip
            key={chip.kind.kind_id}
            label={label}
            size="small"
            clickable
            aria-pressed={chip.selected}
            onClick={(e) => { e.stopPropagation(); onToggle(chip.kind.kind_id); }}
            variant={chip.selected ? 'filled' : 'outlined'}
          />
        );
      })}
    </Box>
  );
}
