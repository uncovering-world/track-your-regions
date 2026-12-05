/**
 * One number test of a kind's rule as a heat strip (#2179, the maintainer's
 * mock of 2026-12-02): pale yellow at 0 to deep red at the kind's best-known
 * place, named at the far end; the line to cross a labelled mark under it; the
 * place a dot with its figure above it, green where it passed.
 *
 * Aqua Claudia's Wikipedia languages: a dot at 24, the line at 34, and the
 * Louvre's 159 at the end. The scale is a log one (`stripPosition`).
 *
 * The drawing is hidden from a screen reader, which reads one sentence in its
 * place; the figure's own button, where it opens a list, stays reachable.
 */

import type { ReactNode } from 'react';
import { Box, Typography, useTheme } from '@mui/material';
import { SPOKEN_ONLY } from '../../shared/CopyButton';
import { NARROW, stripPosition, stripTop, testFigure } from './ruleTestWords';

/** The strip's heat, light and dark: hotter is better known. */
const HEAT = {
  light: ['#fff4c2', '#ffc966', '#f57c35', '#c2252b'],
  dark: ['#4a4320', '#8a6a20', '#b8541f', '#d6383c'],
} as const;

/**
 * A label's anchor at its own share of the strip: its left edge on a mark at 0,
 * its middle at 0.5, its right edge at 1, so a label no wider than the strip
 * never runs off it, however narrow a phone makes the strip.
 */
function anchored(at: number): string {
  return `translateX(-${(at * 100).toFixed(1)}%)`;
}

const percent = (at: number) => `${(at * 100).toFixed(1)}%`;

export interface HeatStripProps {
  /** The test, for the sentence a screen reader reads: "Wikipedia languages". */
  name: string;
  value: number | null;
  line: number | null;
  best: { value: number; name: string } | null;
  passed: boolean;
  /** What the line's mark says before its figure: "line", or "at least" for a floor. */
  lineWords: string;
  /** The figure above the dot where it is more than a figure: the button that opens its list. */
  valueLabel?: ReactNode;
  /** A missing saved figure differs from a check the rule never reached. */
  missingValueWords?: string;
}

/** The sentence a screen reader reads for the strip. */
function stripSentence(props: HeatStripProps): string {
  const { name, value, line, best, passed, lineWords } = props;
  const place = value === null ? props.missingValueWords ?? 'not read' : testFigure(value);
  const against = line === null ? '' : `, ${lineWords} ${testFigure(line)}`;
  const top = best ? `. The best known of the kind, ${best.name}, has ${testFigure(best.value)}` : '';
  return `${name}: ${place}${against}${passed ? ', passed' : ''}${top}.`;
}

export function HeatStrip(props: HeatStripProps) {
  const { value, line, best, passed, lineWords, valueLabel } = props;
  const theme = useTheme();
  const heat = HEAT[theme.palette.mode];
  const pass = theme.palette.mode === 'dark' ? theme.palette.success.main : theme.palette.success.dark;
  const top = stripTop(best?.value ?? null, value, line);
  const at = value === null ? null : stripPosition(value, top);
  const lineAt = line === null ? null : stripPosition(line, top);
  return (
    <>
      <Typography component="span" variant="caption" color="text.secondary" aria-hidden sx={{ alignSelf: 'center' }}>0</Typography>
      <Box sx={{ position: 'relative', height: 50, minWidth: 96 }}>
        <Box component="span" sx={SPOKEN_ONLY}>{stripSentence(props)}</Box>
        <Box aria-hidden sx={{ position: 'absolute', inset: 0 }}>
          <Box sx={{
            position: 'absolute', left: 0, right: 0, top: 18, height: 10, borderRadius: 5,
            background: `linear-gradient(90deg, ${heat[0]}, ${heat[1]} 45%, ${heat[2]} 75%, ${heat[3]})`,
          }} />
          {lineAt !== null && line !== null && (
            <>
              <Box sx={{ position: 'absolute', left: percent(lineAt), top: 12, width: 2, height: 22, ml: '-1px', bgcolor: 'text.primary' }} />
              <Typography component="span" sx={{
                position: 'absolute', left: percent(lineAt), top: 33, fontSize: 12, fontWeight: 600,
                whiteSpace: 'nowrap', transform: anchored(lineAt),
              }}>
                {`${lineWords} ${testFigure(line)}`}
              </Typography>
            </>
          )}
          {at !== null && (
            <Box sx={{
              position: 'absolute', left: percent(at), top: 15, width: 16, height: 16, ml: '-8px', borderRadius: '50%',
              border: 3, borderColor: passed ? pass : 'text.primary', bgcolor: passed ? pass : 'background.paper',
            }} />
          )}
        </Box>
        <Box sx={{
          position: 'absolute', left: percent(at ?? 0), top: -2, fontSize: 12.5, fontWeight: 700,
          whiteSpace: 'nowrap', transform: anchored(at ?? 0), lineHeight: 1.3,
        }}>
          {valueLabel ?? <span aria-hidden>{value === null ? props.missingValueWords ?? 'not read' : testFigure(value)}</span>}
        </Box>
      </Box>
      <Typography component="span" variant="caption" color="text.secondary" aria-hidden sx={{
        lineHeight: 1.25, alignSelf: 'center',
        // Narrow, the best place reads on one line under the strip: "4,687,201 · Archaeological Site of Troy".
        [NARROW]: { gridColumn: '1 / -1', mt: -0.5, '& b': { display: 'inline' }, '& b::after': { content: '" · "', fontWeight: 400 } },
      }}>
        {best && (
          <>
            <Box component="b" sx={{ display: 'block', color: 'text.primary', fontWeight: 600 }}>{testFigure(best.value)}</Box>
            {best.name}
          </>
        )}
      </Typography>
    </>
  );
}
