/**
 * One number test of a kind's rule as a heat strip (#2179, the maintainer's
 * mock of 2026-12-02): pale yellow at 0 to deep red at the best-known place
 * the test compares with, named at the far end; the line to cross a labelled
 * mark under it; the place a dot with its figure above it, green where it
 * passed. A world test runs to the kind's best in the world; a surroundings
 * test to the best place within the radius as the run kept it, with the median
 * of the best places there marked on a row of its own under the line (#2783),
 * and the best itself marked where the line carries the strip past it.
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

/** The strip's height with the line's row of labels, and what each further row under it adds: the median's, the best's. */
const HEIGHT = 50;
const ROW = 18;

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
  /** Whose best the far end is, for the sentence a screen reader reads: "of the kind", "within 150 km". */
  bestOf: string;
  /** Whether the run kept no best place to draw to: the strip runs to its largest figure and says so at its end. */
  bestUnrecorded?: boolean;
  /** The median the line is a share of, marked under the line; absent where the test reads none. */
  median?: { value: number | null; words: string };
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
  const { name, value, line, best, bestOf, bestUnrecorded, median, passed, lineWords } = props;
  const place = value === null ? props.missingValueWords ?? 'not read' : testFigure(value);
  const against = line === null ? '' : `, ${lineWords} ${testFigure(line)}`;
  // The median is a sentence of its own, so none holds more than two figures (interface-writing.md rule 3).
  const middle = median?.value == null ? '' : `. The ${median.words} is ${testFigure(median.value)}`;
  let top = '';
  if (best) top = `. The best known ${bestOf}, ${best.name}, has ${testFigure(best.value)}`;
  else if (bestUnrecorded) top = `. The best known ${bestOf} is not recorded yet`;
  return `${name}: ${place}${against}${passed ? ', passed' : ''}${middle}${top}.`;
}

/** A labelled mark on the strip: a tick through it, its words under it on the row `labelTop`. */
function Mark({ at, labelTop, tick, children }: {
  at: number; labelTop: number; tick: { top: number; height: number; width: number; color: string }; children: string;
}) {
  return (
    <>
      <Box sx={{ position: 'absolute', left: percent(at), top: tick.top, width: tick.width, height: tick.height, ml: `-${tick.width / 2}px`, bgcolor: tick.color }} />
      <Typography component="span" sx={{
        position: 'absolute', left: percent(at), top: labelTop, fontSize: 12, fontWeight: 600,
        whiteSpace: 'nowrap', transform: anchored(at), color: tick.color,
      }}>
        {children}
      </Typography>
    </>
  );
}

export function HeatStrip(props: HeatStripProps) {
  const { value, line, best, bestUnrecorded, median, passed, lineWords, valueLabel } = props;
  const theme = useTheme();
  const heat = HEAT[theme.palette.mode];
  const pass = theme.palette.mode === 'dark' ? theme.palette.success.main : theme.palette.success.dark;
  const middle = median?.value ?? null;
  const top = stripTop(best?.value ?? null, value, line, middle);
  const at = value === null ? null : stripPosition(value, top);
  const lineAt = line === null ? null : stripPosition(line, top);
  const middleAt = middle === null ? null : stripPosition(middle, top);
  // A line over the best place nearby (readers' line is half again the median, so a neighbourhood of places
  // equally well read puts it there) carries the strip past the best: the best is then marked where it stands,
  // so the end is never read as the best's figure.
  const bestAt = best && best.value < top ? stripPosition(best.value, top) : null;
  const rows = (median ? 1 : 0) + (bestAt === null ? 0 : 1);
  return (
    <>
      <Typography component="span" variant="caption" color="text.secondary" aria-hidden sx={{ alignSelf: 'center' }}>0</Typography>
      <Box sx={{ position: 'relative', height: HEIGHT + rows * ROW, minWidth: 96 }}>
        <Box component="span" sx={SPOKEN_ONLY}>{stripSentence(props)}</Box>
        <Box aria-hidden sx={{ position: 'absolute', inset: 0 }}>
          <Box sx={{
            position: 'absolute', left: 0, right: 0, top: 18, height: 10, borderRadius: 5,
            background: `linear-gradient(90deg, ${heat[0]}, ${heat[1]} 45%, ${heat[2]} 75%, ${heat[3]})`,
          }} />
          {/* The median under the line: its own row, so the two never overlap where they stand close. */}
          {middleAt !== null && middle !== null && (
            <Mark at={middleAt} labelTop={47} tick={{ top: 14, height: 18, width: 2, color: theme.palette.text.secondary }}>
              {`median ${testFigure(middle)}`}
            </Mark>
          )}
          {bestAt !== null && best && (
            <Mark at={bestAt} labelTop={median ? 65 : 47} tick={{ top: 14, height: 18, width: 2, color: theme.palette.text.secondary }}>
              {`best ${testFigure(best.value)}`}
            </Mark>
          )}
          {lineAt !== null && line !== null && (
            <Mark at={lineAt} labelTop={33} tick={{ top: 12, height: 22, width: 2, color: theme.palette.text.primary }}>
              {`${lineWords} ${testFigure(line)}`}
            </Mark>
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
        {!best && bestUnrecorded && 'Best nearby not recorded yet'}
      </Typography>
    </>
  );
}
