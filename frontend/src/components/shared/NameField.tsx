/**
 * The curation dialog's *Name* field, with the title of the place's English
 * article under it where that is another name (#3476): "Its English Wikipedia
 * article is called Sannenzaka. Use this name" under *Three-year Slope*.
 */

import { useRef } from 'react';
import { Link, TextField, Typography } from '@mui/material';
import type { FieldProps } from '../../hooks/useEditForm';
import { offeredArticleName } from '../../utils/articleName';

export function NameField({ field, articleName, onPick }: {
  field: FieldProps<string>;
  articleName: string | null | undefined;
  onPick: (name: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const offered = offeredArticleName(articleName, [field.value]);
  return (
    <>
      <TextField label="Name" inputRef={input} {...field} fullWidth size="small" required />
      {offered && (
        <Typography variant="caption" color="text.secondary" sx={{ mt: -1.5, ml: 1.75 }}>
          Its English Wikipedia article is called <strong>{offered}</strong>.{' '}
          <Link
            component="button"
            type="button"
            variant="caption"
            // The offer goes once it is taken, so the keyboard goes on from the field it filled.
            onClick={() => { onPick(offered); input.current?.focus(); }}
          >
            Use this name
          </Link>
        </Typography>
      )}
    </>
  );
}
