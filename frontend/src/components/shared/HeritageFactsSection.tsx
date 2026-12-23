/**
 * The World Heritage block of the curate dialog (#2648): what the List says of
 * the site as its record holds it, the dialog that corrects its criteria and
 * its area, and its stays on the Danger List, a dated fact with an act of its
 * own on each (`DatedFactRows`). Seville reads: listed since 1987, three
 * criteria, 12 ha, no Danger List stay recorded.
 *
 * Drawn only for a place UNESCO holds as a World Heritage Site; for any other
 * place the read answers none and the block is not there.
 */

import { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchPlaceHeritage } from '../../api/heritage';
import { queryKeys } from '../../api/queryKeys';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { areaText, listedSince } from '../../utils/heritageWords';
import { CriteriaChips } from '../curation/CriteriaChips';
import { DatedFactRows } from './DatedFactRows';
import { HeritageCorrectionDialog } from './HeritageCorrectionDialog';

export function HeritageFactsSection({ experienceId, name, regionId, enabled = true }: {
  experienceId: number;
  name: string;
  regionId?: number | null;
  /** Whether the place may be a World Heritage Site: off, nothing is read. */
  enabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const [correcting, setCorrecting] = useState(false);
  const heritageKey = queryKeys.curation.placeHeritage(experienceId);
  // The badge reads the stays: one corrected moves "In Danger since".
  const refreshReaders = () => invalidateExperiences(queryClient, { regionId: regionId ?? undefined, experienceId });
  const read = useQuery({
    queryKey: heritageKey,
    queryFn: () => fetchPlaceHeritage(experienceId),
    enabled,
    staleTime: 0,
  });
  const record = read.data?.heritage;
  if (!record) return null;
  const { facts: listed } = record;
  const since = listedSince(listed.listings);
  const rows: Array<[string, React.ReactNode]> = [
    ['Listed since', since === null ? 'Not given' : String(since)],
    ['Criteria', <CriteriaChips key="criteria" criteria={listed.criteria ?? []} />],
    ['Area', areaText(listed.area_ha)],
  ];

  return (
    <Box sx={{ mb: 2 }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>World Heritage</Typography>
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, px: 2, py: 1.5 }}>
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.75, m: 0, mb: 1.5 }}>
          {rows.map(([label, value]) => (
            <Box key={label} sx={{ display: 'contents' }}>
              <Typography component="dt" variant="caption" color="text.secondary" sx={{ pt: 0.25 }}>{label}</Typography>
              <Typography component="dd" variant="body2" sx={{ m: 0 }}>{value}</Typography>
            </Box>
          ))}
        </Box>
        <Button size="small" variant="outlined" onClick={() => setCorrecting(true)}>Correct the criteria or the area…</Button>
        <Box sx={{ mt: 1.5 }}>
          <DatedFactRows
            fact="endangered" experienceId={experienceId} name={name} regionId={regionId}
            onAnswered={() => {
              void queryClient.invalidateQueries({ queryKey: heritageKey });
              refreshReaders();
            }}
          />
        </Box>
      </Box>
      {correcting && (
        <HeritageCorrectionDialog
          experienceId={experienceId}
          record={record}
          regionId={regionId}
          onClose={() => setCorrecting(false)}
          onSaved={(result) => {
            queryClient.setQueryData(heritageKey, { heritage: result.heritage });
            refreshReaders();
            setCorrecting(false);
          }}
        />
      )}
    </Box>
  );
}
