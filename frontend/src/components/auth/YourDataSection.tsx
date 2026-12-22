import { useMutation } from '@tanstack/react-query';
import { Button, Stack, Typography } from '@mui/material';
import { exportFileName, type ExportFormat } from '@tyr/shared/accountExport';
import { readMyExport } from '../../api/myExport';
import { saveFile } from '../../utils/saveFile';
import { ReadFailedNote } from '../shared/ReadFailedNote';

const FILES: readonly { format: ExportFormat; label: string }[] = [
  { format: 'json', label: 'Download JSON' },
  { format: 'csv', label: 'Download spreadsheet (CSV)' },
];

/** The two files a signed-in traveller takes their own data away in (#591, `docs/tech/data-export.md`). */
export function YourDataSection() {
  const download = useMutation({
    mutationFn: async (format: ExportFormat) => saveFile(await readMyExport(format), exportFileName(new Date(), format)),
    // The file is the traveller's, on their device: no copy of it waits in the cache.
    gcTime: 0,
  });

  return (
    <>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Both files hold your visits, trips and notes, and the JSON file also holds your account and settings.
      </Typography>
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
        {FILES.map(({ format, label }) => (
          <Button
            key={format} variant="outlined" size="small" onClick={() => download.mutate(format)}
            disabled={download.isPending} loading={download.isPending && download.variables === format}
          >
            {label}
          </Button>
        ))}
      </Stack>
      {download.isError && (
        <ReadFailedNote sx={{ mt: 2 }} onRetry={() => download.mutate(download.variables)}>
          The file was not downloaded. Your data is unchanged.
        </ReadFailedNote>
      )}
    </>
  );
}
