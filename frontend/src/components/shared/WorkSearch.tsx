import { InputAdornment, TextField, type TextFieldProps } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';

interface WorkSearchProps {
  value: string;
  onChange: (value: string) => void;
  sx?: TextFieldProps['sx'];
}

/** Where a work is looked for by its title or its maker: over a region's works, and over a museum's. */
export function WorkSearch({ value, onChange, sx }: WorkSearchProps) {
  return (
    <TextField
      size="small"
      placeholder="Work or artist"
      value={value}
      onChange={event => onChange(event.target.value)}
      sx={[{ '& input::-webkit-search-cancel-button': { filter: 'grayscale(1)' } }, ...(Array.isArray(sx) ? sx : [sx])]}
      slotProps={{
        htmlInput: { 'aria-label': 'Find a work or an artist', type: 'search' },
        input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> },
      }}
    />
  );
}
