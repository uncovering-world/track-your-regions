/**
 * Why a place is in its kind, or out of it, opened into the kind's rule as
 * tests (#2179, the maintainer's mock of 2026-12-02). The review card's "Why it
 * is in" or "Why it is out" cell keeps its claim on top, and under it, open by
 * default, the rule's tests:
 *
 * - **Fame in the world**: the place's Wikipedia languages and readers a year,
 *   each a heat strip from 0 to the kind's best-known place with the run's
 *   line on it (`HeatStrip`); the count of languages opens their list. Then
 *   whether a Wikivoyage guide uses it, its count opening the guides'
 *   articles, and whether Atlas Obscura lists it, linking its page, with the
 *   readers a year either mark lets a place in at.
 * - **Fame nearby**: the surroundings tier's tests as the run kept them,
 *   against the best places within 150 km; or "not needed" where the world
 *   line let it in.
 *
 * Cathedral Square, in Squares & streets: 15 languages on a line of 15, ticked;
 * 24,820 readers under a line of 43,243; no guide; fame nearby not needed.
 * Aqua Claudia, kept out of Archaeology: 24 languages under 34, 45,185 readers
 * under 147,700, and nearby 61 languages under a line of 61.
 */

import { useState, type ReactNode } from 'react';
import { Box, IconButton, Link, Stack, Typography, useTheme } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { fetchAdmissionFigures, type AdmissionFigures } from '../../../api/admissionFigures';
import { queryKeys } from '../../../api/queryKeys';
import { readershipYearWords } from '../../../utils/dateFormat';
import { safeHref } from '../../../utils/safeHref';
import { SPOKEN_ONLY } from '../../shared/CopyButton';
import { GuideArticlesButton } from '../../shared/GuideArticlesButton';
import { HelpHint } from '../HelpHint';
import { HeatStrip } from './HeatStrip';
import { RuleStage } from './RuleStage';
import { nearbyOutcome, worldOutcome } from './decisionWords';
import { LanguagesButton } from './LanguagesButton';
import { NARROW, TEST_NAMES, VENUES_ALONG, hasTests, nearbyHeading, overTheWorldLine, testFigure } from './ruleTestWords';

/** Read again after ten minutes, or at once after an answer, which invalidates `reviewQueueAll`. */
const FIGURES_STALE_MS = 10 * 60_000;

type World = NonNullable<AdmissionFigures['world']>;
type Nearby = NonNullable<AdmissionFigures['nearby']>;

const ROW = {
  display: 'grid',
  gridTemplateColumns: 'minmax(150px, 210px) auto minmax(140px, 1fr) minmax(80px, 160px)',
  columnGap: 1.25,
  alignItems: 'center',
  py: 0.5,
  // Under 560 px of card the name takes its own line and the strip the row's whole width, its 0 at its left end.
  [NARROW]: { gridTemplateColumns: 'auto minmax(0, 1fr)', '& > :first-child': { gridColumn: '1 / -1' } },
} as const;

const GROUP = { fontSize: 13, fontWeight: 600, color: 'text.secondary', mt: 1.5, mb: 0.25 } as const;

/** The membership's figures; none asked where there is no membership. */
export function useAdmissionFigures(membershipId: number | null | undefined) {
  return useQuery({
    queryKey: queryKeys.curation.admissionFigures(membershipId ?? 0),
    queryFn: () => fetchAdmissionFigures(membershipId!),
    enabled: membershipId != null,
    staleTime: FIGURES_STALE_MS,
  });
}

/**
 * A figures read that failed, in its place under the answers, with a way to
 * ask again: the answers above stand without it.
 */
export function FiguresUnread({ onRetry }: { onRetry: () => unknown }) {
  return (
    <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
      The figures the rule read could not be loaded.{' '}
      <Link component="button" type="button" variant="body2" onClick={() => { onRetry(); }}>Try again</Link>
    </Typography>
  );
}

/**
 * Why an arrival is in, as its table's cell says it: the door's own words where
 * one let it in, else "Over the world tier's bars" where the figures pass one
 * of its tests; null where neither says.
 */
export function admissionClaim(asked: string | undefined, figures: AdmissionFigures | undefined): string | null {
  if (asked) return asked;
  return figures && overTheWorldLine(figures) ? 'Over the world tier’s bars' : null;
}

/** A test's name with its mark: ✓ where it passed, a dash where it did not. */
function TestName({ passed, children }: { passed: boolean; children: ReactNode }) {
  const theme = useTheme();
  const pass = theme.palette.mode === 'dark' ? theme.palette.success.main : theme.palette.success.dark;
  return (
    <Stack direction="row" spacing={1} alignItems="center" sx={{ fontSize: 14 }}>
      <Box component="span" aria-hidden sx={{ width: 14, fontWeight: 700, color: passed ? pass : 'text.secondary' }}>{passed ? '✓' : '–'}</Box>
      <span>{children}</span>
    </Stack>
  );
}

/** A yes or no the rule read, as a read-only checkbox; a dash where it was not asked. */
function Ticked({ on, children }: { on: boolean | null; children: ReactNode }) {
  const theme = useTheme();
  const pass = theme.palette.mode === 'dark' ? theme.palette.success.main : theme.palette.success.dark;
  let spoken = ', not asked';
  let mark = '–';
  if (on !== null) {
    spoken = on ? ', yes' : ', no';
    mark = on ? '✓' : '';
  }
  return (
    <Stack direction="row" spacing={1} alignItems="center" sx={{ fontSize: 14 }}>
      <Box component="span" aria-hidden sx={{
        width: 16, height: 16, flex: 'none', border: 2, borderRadius: '3px', display: 'inline-flex', alignItems: 'center',
        justifyContent: 'center', fontSize: 12, fontWeight: 700, lineHeight: 1,
        borderColor: on ? pass : 'text.secondary', bgcolor: on ? pass : 'transparent',
        color: on === null ? 'text.secondary' : 'background.paper',
      }}>
        {mark}
      </Box>
      <Box component="span" sx={on === null ? { color: 'text.secondary' } : undefined}>{children}</Box>
      <Box component="span" sx={SPOKEN_ONLY}>{spoken}</Box>
    </Stack>
  );
}

/** Whether a guide or a list names the place, and the readers a year either lets it in at. */
function NamedRow({ world, name, membershipId }: { world: World; name: string; membershipId: number | null }) {
  const { named } = world;
  const readers = world.tests.find(test => test.signal === 'readers');
  const readersPassed = readers?.value != null && named.readersLine !== null && readers.value >= named.readersLine;
  const atlasPage = safeHref(named.atlasUrl);
  return (
    <>
    <Box sx={ROW}>
      <TestName passed={named.passed}>Guide or list + readership</TestName>
      <Stack spacing={0.75} sx={{ gridColumn: 'span 2', [NARROW]: { gridColumn: '1 / -1' }, py: 0.5 }}>
        <Typography variant="caption" color="text.secondary">A mark below AND the readership minimum are required.</Typography>
        <Ticked on={named.guide}>
          A Wikivoyage guide uses it
          {named.guides !== null && membershipId !== null && (
            <>
              {' '}
              <GuideArticlesButton membershipId={membershipId} placeName={name} spoken={`${testFigure(named.guides)} Wikivoyage editions`}
                yes={named.guide === true || (named.guides ?? 0) > 0}>
                {`${testFigure(named.guides)} ▾`}
              </GuideArticlesButton>
            </>
          )}
        </Ticked>
        {named.atlas === null ? (
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Ticked on={null}>Atlas Obscura: not asked</Ticked>
            <HelpHint text="The run asks Atlas Obscura only where no guide uses the place and its readers come near the line." label="when Atlas Obscura is asked" />
          </Stack>
        ) : (
          <Ticked on={named.atlas}>
            {atlasPage
              ? <Link href={atlasPage} target="_blank" rel="noopener noreferrer" underline="hover">Atlas Obscura lists it ↗</Link>
              : 'Atlas Obscura lists it'}
          </Ticked>
        )}
        {named.heritage !== null && <Ticked on={named.heritage}>On the World Heritage List</Ticked>}
      </Stack>
      <Typography component="span" variant="caption" color="text.secondary" sx={{ [NARROW]: { gridColumn: '1 / -1' } }}>
        One of these marks
      </Typography>
    </Box>
    <Box sx={ROW}>
      <TestName passed={readersPassed}>Readers with a guide or list</TestName>
      <HeatStrip name="Readers with a guide or list" value={readers?.value ?? null} line={named.readersLine}
        best={readers?.best ?? null} passed={readersPassed} lineWords="at least" />
    </Box>
    </>
  );
}

function WorldGroup({ world, figures, name, membershipId }: {
  world: World; figures: AdmissionFigures; name: string; membershipId: number | null;
}) {
  return (
    <>
      <Stack direction="row" spacing={0.5} alignItems="center" sx={GROUP}>
        <span>Fame in the world</span>
        <HelpHint text="Each strip runs from 0 to the best-known place of the kind, on a log scale." label="how the strips are drawn" />
      </Stack>
      <Typography variant="caption" color="text.secondary">Any ONE route below is enough for world selection.</Typography>
      {world.tests.map((test) => (
        <Box key={test.signal} sx={ROW}>
          <TestName passed={test.passed}>{TEST_NAMES[test.signal]}</TestName>
          <HeatStrip
            name={TEST_NAMES[test.signal]}
            value={test.value}
            line={test.line}
            best={test.best}
            passed={test.passed}
            lineWords="line"
            valueLabel={test.signal === 'editions' && test.value !== null
              ? <LanguagesButton count={test.value} languages={figures.languages} placeName={name} />
              : undefined}
          />
        </Box>
      ))}
      <NamedRow world={world} name={name} membershipId={membershipId} />
      {world.year && (
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
          Readers are counted from {readershipYearWords(world.year)}.
        </Typography>
      )}
    </>
  );
}

function minimumWords(test: Nearby['minimums'][number]): string {
  if (test.result === 'notRead') return 'Not checked after the earlier minimum failed.';
  if (test.result === 'failed') return 'Below the required minimum.';
  if (test.line === null) return 'Passed before comparison. The numeric minimum was not saved.';
  return 'Minimum passed.';
}

function comparisonWords(test: Nearby['tests'][number]): string {
  if (test.passed) return 'Qualifying route';
  if (test.line === null) return 'Not compared';
  return test.value === null ? 'Value not recorded' : 'Below the line';
}

function NearbyGroup({ nearby }: { nearby: Nearby }) {
  const tests = nearby.read === 'read' ? nearby.tests : [];
  return (
    <>
      <Typography sx={GROUP}>{nearbyHeading(nearby)}</Typography>
      {nearby.minimums.length > 0 && (
        <>
          <Typography sx={GROUP}>Required minimums: ALL must pass</Typography>
          {nearby.minimums.map(test => (
            <Box key={test.signal}>
              <Box sx={ROW}>
                <TestName passed={test.result === 'passed'}>{TEST_NAMES[test.signal]}</TestName>
                <HeatStrip name={`Minimum ${TEST_NAMES[test.signal]}`} value={test.value} line={test.line}
                  best={nearby.tests.find(row => row.signal === test.signal)?.best ?? null}
                  missingValueWords={test.result === 'notRead' ? 'not checked' : 'not recorded'}
                  passed={test.result === 'passed'} lineWords="at least" />
              </Box>
              <Typography variant="caption" color="text.secondary" component="p">
                {minimumWords(test)}
              </Typography>
            </Box>
          ))}
        </>
      )}
      {tests.length > 0 && <Typography sx={GROUP}>Comparison with neighbours: any ONE must pass</Typography>}
      {tests.map((test) => {
        const testName = test.signal === 'venues' && nearby.along ? VENUES_ALONG : TEST_NAMES[test.signal];
        return (
          <Box key={test.signal} sx={ROW}>
            <TestName passed={test.passed}>
              <Box component="span">
                {testName}
                <Typography component="span" variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {comparisonWords(test)}
                </Typography>
              </Box>
            </TestName>
            <HeatStrip
              name={testName}
              value={test.value}
              line={test.line}
              best={test.best}
              passed={test.passed}
              lineWords="line"
            />
          </Box>
        );
      })}
    </>
  );
}

export function RuleTests({ summary, figures, name, membershipId }: {
  /** The cell's claim: why the rule let it in or kept it out, in words. */
  summary: ReactNode;
  /** What the rule read; the claim alone until it comes, or where the kind has no tiers. */
  figures: AdmissionFigures | undefined;
  /** The place, for the lists' names. */
  name: string;
  membershipId: number | null;
}) {
  const [open, setOpen] = useState(true);
  if (!hasTests(figures)) return <>{summary}</>;
  const { world, nearby } = figures;
  return (
    <Box sx={{ containerType: 'inline-size' }}>
      <Stack direction="row" spacing={0.5} alignItems="flex-start">
        <IconButton
          size="small"
          aria-expanded={open}
          aria-label={open ? 'Hide the rule’s tests' : 'Show the rule’s tests'}
          onClick={() => setOpen((was) => !was)}
          sx={{ p: 0, mt: '1px', color: 'primary.main', fontSize: 14, width: 18 }}
        >
          {open ? '▾' : '▸'}
        </IconButton>
        <Box sx={{ minWidth: 0 }}>{summary}</Box>
      </Stack>
      {open && (
        <Box sx={{ minWidth: 0 }}>
          {world && (
            <RuleStage title="1. World selection" outcome={worldOutcome(figures)}>
              <WorldGroup world={world} figures={figures} name={name} membershipId={membershipId} />
            </RuleStage>
          )}
          {nearby && (
            <RuleStage title="2. Nearby selection" outcome={nearbyOutcome(figures)}>
              <NearbyGroup nearby={nearby} />
            </RuleStage>
          )}
        </Box>
      )}
    </Box>
  );
}
