/** Additional conditions come from the kind's own rule endpoint, shared with the existing rule help. */
import { Box, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { fetchKindRule } from '../../../api/kindRule';
import { queryKeys } from '../../../api/queryKeys';
import { ParameterReference } from './ThresholdOrigin';
import { testFigure } from './ruleTestWords';

export interface DecisionKind { id: number; name: string; type?: string | null }

export function KindConditions({ kind }: { kind?: DecisionKind }) {
  const { data } = useQuery({
    queryKey: queryKeys.curation.kindRule(kind?.id ?? 0),
    queryFn: () => fetchKindRule(kind!.id), enabled: kind !== undefined, staleTime: 10 * 60_000,
  });
  const near = data?.surroundings;
  if (!kind || !near) return null;
  const guideRequired = kind.type != null && near.guideOnlyTypes.includes(kind.type);
  if (!guideRequired && !near.mapped) return null;
  return (
    <Box sx={{ borderLeft: 2, borderColor: 'divider', pl: 1.5, my: 1 }}>
      <Typography sx={{ fontSize: 13, fontWeight: 600 }}>AND: conditions for {kind.name}</Typography>
      {guideRequired && <Typography variant="body2">
        This type also needs a Wikivoyage guide to use it.
        {kind.type != null && near.heritageTypes.includes(kind.type) && ' A heritage designation that still holds can stand for the guide.'}
      </Typography>}
      {near.mapped && <Typography variant="body2">
        An OpenStreetMap object must identify this archaeological site, or a ruin under its name must be mapped within {testFigure(near.mapped.namedRuinWithinM)} m.
        {near.mapped.listedStands && ' A World Heritage listing can also stand for the map.'}
        {' '}A site already in also stays while the ruin or dig that showed it is still mapped, whatever its name now.
      </Typography>}
      <ParameterReference reference={data?.reference ?? []} keys={['kind.mapped', 'kind.namedRuin', 'kind.heritageMap', 'kind.guideTypes', 'kind.heritageTypes']} />
      <Typography variant="caption" color="text.secondary">Current kind rule. The saved reason above states the outcome of this decision.</Typography>
    </Box>
  );
}
