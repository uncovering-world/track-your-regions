/** Saved arithmetic and the current rule's research are separate: an old run did not necessarily use today's parameters. */
import { Box, Link, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import type { KindRule } from '../../../api/kindRule';
import { formatDay } from '../../../utils/dateFormat';
import { testFigure } from './ruleTestWords';

type Reference = NonNullable<KindRule['reference']>;
const DETAILS = { mt: 0.75, fontSize: 13, '& > summary': { color: 'primary.main', cursor: 'pointer' } } as const;

export function ParameterReference({ reference, keys }: { reference: Reference; keys?: readonly string[] }) {
  const parameters = keys ? reference.filter(parameter => keys.includes(parameter.key)) : reference;
  if (!parameters.length) return null;
  return (
    <Box component="details" sx={DETAILS}>
      <summary>Why this rule uses these parameters</summary>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ my: 1 }}>
        Current rule reference. These settings are not substituted for missing figures in an older decision.
      </Typography>
      {parameters.map(parameter => {
        const [path, section] = parameter.evidence.split(' § ');
        const source = path.split('/').at(-1)?.replace(/\.md$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/^\d+-/, '').replaceAll('-', ' ');
        return (
          <Box key={parameter.key} sx={{ mb: 1.5 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{parameter.label}: {parameter.value}</Typography>
            <Typography variant="body2" component="blockquote" sx={{ m: 0 }}>
              {parameter.derivation.replace(/ADR-\d+/g, 'the documented rule').replace(/#\d+/g, 'the study')}
            </Typography>
            <Typography variant="caption" color="text.secondary" component="p">
              Derived {formatDay(parameter.date)}.{' '}
              {/^docs\/[a-zA-Z0-9/_-]+\.md$/.test(path) && (
                <Link href={`https://github.com/uncovering-world/track-your-regions/blob/main/${path}`} target="_blank" rel="noopener noreferrer">
                  {source}{section ? ` · ${section}` : ''} ↗
                </Link>
              )}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}

export function ThresholdOrigin({ line, median, reference = [], keys, children }: {
  line: number | null;
  median?: number | null;
  reference?: Reference;
  keys: readonly string[];
  children?: ReactNode;
}) {
  return (
    <Box component="details" sx={{ ...DETAILS, gridColumn: '1 / -1', mb: 0.5 }}>
      <summary>{line === null ? 'About this threshold' : `Where the threshold ${testFigure(line)} comes from`}</summary>
      <Box sx={{ bgcolor: 'background.shade50', p: 1.5, mt: 0.75, borderRadius: 1 }}>
        <Typography variant="body2" component="p">
          {line === null ? 'The numeric threshold was not saved for this decision.' : `Saved threshold: ${testFigure(line)}.`}
          {median != null && line !== null && ` Reference: ${testFigure(median)}, the saved median of the best neighbours.`}
        </Typography>
        {median != null && median > 0 && line !== null && (
          <Typography variant="body2" sx={{ mt: 0.5 }}>
            Threshold / reference: {testFigure(line)} / {testFigure(median)} = {testFigure(100 * line / median)}%.
            {' '}The ratio is calculated from the saved figures. Rounding may affect it.
          </Typography>
        )}
        {children}
        <ParameterReference reference={reference} keys={keys} />
      </Box>
    </Box>
  );
}
