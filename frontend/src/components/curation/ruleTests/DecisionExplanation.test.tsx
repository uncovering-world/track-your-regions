import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AdmissionFigures } from '../../../api/admissionFigures';
import type { KindRule } from '../../../api/kindRule';
import { queryKeys } from '../../../api/queryKeys';
import { admissionClaim, RuleTests } from './RuleTests';
import type { DecisionKind } from './KindConditions';

const figures: AdmissionFigures = {
  decision: { admitted: false, tier: 'surroundings', reason: 'below-surroundings-cut' },
  world: null, languages: [],
  nearby: {
    read: 'read', radiusKm: 150, best: 10, neighbours: 412, tooFew: null, along: false,
    minimums: [{ signal: 'editions', value: 24, line: 2, result: 'passed' }],
    tests: [{ signal: 'guides', value: 0, line: 1, median: 4, passed: false, best: null, bestUnrecorded: true }],
  },
};
const near: NonNullable<KindRule['surroundings']> = {
  radiusKm: 150, best: 10, minLanguages: 2, minReaders: 3000, guideShare: 0.25, guideGroupFloor: 5,
  editionsShare: 1, editionsGroupFloor: 25, readersShare: 1.5, readersGroupFloor: 25,
  thinGroupMinimum: 5, thinGroupExponent: 0.5,
  guideOnlyTypes: [], heritageTypes: [], venues: null, mapped: null,
};
function show(value = figures, kind?: DecisionKind, rule?: KindRule) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (kind && rule) client.setQueryData(queryKeys.curation.kindRule(kind.id), rule);
  return render(<QueryClientProvider client={client}>
    <RuleTests summary={<span>Saved decision</span>} figures={value} name="Aqua Claudia" membershipId={null} kind={kind} />
  </QueryClientProvider>);
}

describe('a curator can follow the decision without knowing the code', () => {
  it('states that nearby selection requires both groups, with alternatives inside the comparison group', () => {
    show();
    expect(screen.getByText('Both groups: ALL minimums AND at least ONE comparison')).toBeInTheDocument();
    expect(screen.getByText('AND: the comparison group below must also pass')).toBeInTheDocument();
    expect(screen.getByText('Comparison with neighbours: any ONE must pass')).toBeInTheDocument();
    expect(screen.getByText('Not included: no complete selection route')).toBeInTheDocument();
  });
  it('shows saved arithmetic even when the current rule now uses another share', () => {
    show(figures, { id: 5, name: 'Archaeology' }, {
      world: null, surroundings: near, keptOut: null,
      reference: [{ key: 'nearby.guides', label: 'Share of the guide median', value: '50%',
        derivation: 'The current rule was revised.', evidence: 'docs/research/example.md § Method', date: '2026-12-01' }],
    });
    fireEvent.click(screen.getByText('Where the threshold 1 comes from'));
    expect(screen.getByText(/Threshold \/ reference: 1 \/ 4 = 25%/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Why this rule uses these parameters'));
    expect(screen.getByText('Share of the guide median: 50%')).toBeInTheDocument();
    expect(screen.getByText(/Current rule reference/)).toBeInTheDocument();
    expect(screen.getByText('line 1')).toBeInTheDocument();
    expect(screen.queryByText('line 2')).toBeNull();
  });
  it('keeps museum decisions on their own algorithm', () => {
    show({ ...figures, world: null, nearby: null, decision: {
      admitted: false, tier: null, reason: 'painting-share', why: { code: 'painting-share', evidence: { paintings: 4, total: 20 } },
    } });
    expect(screen.getByText('Not included by this kind’s own rule')).toBeInTheDocument();
    expect(screen.getByText(/at least half are paintings/)).toBeInTheDocument();
    expect(screen.queryByText('1. World selection')).toBeNull();
    expect(screen.queryByText('2. Nearby selection')).toBeNull();
  });
  it('keeps a museum on its own rule even without a reason code and with passing world figures', () => {
    const museum: AdmissionFigures = { ...figures, decision: { admitted: true, tier: 'world', reason: null, museumRule: true },
      nearby: null,
      world: {
        tests: [{ signal: 'readers', value: 1000, line: 500, passed: true, best: null }],
        named: { guide: false, guides: 0, atlas: null, atlasUrl: null, heritage: null, readersLine: 300, passed: false },
        year: null,
      },
    };
    expect(admissionClaim(undefined, museum)).toBe('Admitted by the museum rule. Its exact route was not recorded.');
    show(museum);
    expect(screen.getByText('Included by this kind’s own rule')).toBeInTheDocument();
    expect(screen.getByText('Not the deciding step')).toBeInTheDocument();
    expect(screen.getByText(/Fame figures below are context/)).toBeInTheDocument();
    expect(screen.queryByText(/One complete route is enough/)).toBeNull();
  });
  it('shows the bridge type’s guide condition and heritage exception', () => {
    show(figures, { id: 8, name: 'Bridges & engineering marvels', type: 'bridge' }, {
      world: null, keptOut: null,
      surroundings: { ...near, guideOnlyTypes: ['bridge', 'tunnel'], heritageTypes: ['bridge'] },
    });
    expect(screen.getByText(/This type also needs a Wikivoyage guide/)).toHaveTextContent(/heritage designation/);
    expect(screen.queryByText(/An OpenStreetMap object must identify this archaeological site/)).toBeNull();
  });
  it('shows archaeology’s map condition without giving it the bridge rule', () => {
    show(figures, { id: 5, name: 'Archaeology', type: 'site' }, {
      world: null, keptOut: null,
      surroundings: { ...near, mapped: { listedStands: true, namedRuinWithinM: 2500 } },
    });
    expect(screen.getByText(/An OpenStreetMap object must identify this archaeological site/)).toHaveTextContent('2,500 m');
    expect(screen.getByText(/A site already in also stays while the ruin or dig that showed it is still mapped/)).toBeInTheDocument();
    expect(screen.queryByText(/This type also needs a Wikivoyage guide/)).toBeNull();
  });
  it('does not turn a curator pin into automatic selection by fame', () => {
    show({ ...figures, decision: { ...figures.decision, pinned: true, admitted: true } });
    expect(screen.getByText('Included by a curator’s decision')).toBeInTheDocument();
    expect(screen.getByText(/Fame figures below are context/)).toBeInTheDocument();
    expect(screen.queryByText(/One complete route is enough/)).toBeNull();
  });
});
