import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AdmissionFigures } from '../../../api/admissionFigures';

vi.mock('../../../api/guideArticles', () => ({ fetchGuideArticles: vi.fn() }));

import { fetchGuideArticles } from '../../../api/guideArticles';
import { FIRST_LOOK, RuleTests, admissionClaim } from './RuleTests';

/**
 * The kind's rule as tests (#2179), on the three cards of the maintainer's
 * mock of 2026-12-02, with dev's figures of that day: Cathedral Square, let
 * into Squares & streets on its Wikipedia languages; Aqua Claudia, kept out of
 * Archaeology short of every line; Piazza San Marco, whose guides open their
 * list. The best-known places are dev's.
 */
const CATHEDRAL_SQUARE: AdmissionFigures = {
  decision: { admitted: true, tier: 'world', reason: null },
  world: {
    tests: [
      { signal: 'editions', value: 15, line: 15, passed: true, best: { value: 99, name: 'Red Square (Moscow)' } },
      { signal: 'readers', value: 24_820, line: 43_243, passed: false, best: { value: 758_432, name: 'Avenue des Champs-Élysées' } },
    ],
    named: { guide: false, guides: 0, atlas: null, atlasUrl: null, heritage: null, readersLine: 10_715, passed: false },
    year: '2025-11 to 2026-10',
  },
  nearby: { read: 'notNeeded', radiusKm: null, best: null, neighbours: null, tooFew: null, along: false, minimums: [], tests: [] },
  languages: [
    { host: 'ru', title: 'Соборная площадь (Москва)', url: 'https://ru.wikipedia.org/wiki/Соборная_площадь_(Москва)' },
    { host: 'en', title: 'Cathedral Square, Moscow', url: 'https://en.wikipedia.org/wiki/Cathedral_Square,_Moscow' },
    { host: 'de', title: 'Kathedralenplatz (Moskauer Kreml)', url: 'https://de.wikipedia.org/wiki/Kathedralenplatz_(Moskauer_Kreml)' },
  ],
};

const AQUA_CLAUDIA: AdmissionFigures = {
  decision: { admitted: false, tier: 'world', reason: 'below-world-bars' },
  world: {
    tests: [
      { signal: 'editions', value: 24, line: 34, passed: false, best: { value: 159, name: 'Louvre Museum' } },
      { signal: 'readers', value: 45_185, line: 147_700, passed: false, best: { value: 4_687_201, name: 'Archaeological Site of Troy' } },
    ],
    named: { guide: false, guides: 0, atlas: false, atlasUrl: null, heritage: false, readersLine: 24_927, passed: false },
    year: '2025-11 to 2026-10',
  },
  nearby: {
    read: 'read', radiusKm: 150, best: 10, neighbours: 412, tooFew: null, along: false, minimums: [],
    // Kept before runs recorded the best place within the radius (#2783).
    tests: [
      { signal: 'editions', value: 24, median: 61, line: 61, passed: false, best: null, bestUnrecorded: true },
      { signal: 'readers', value: 45_185, median: 236_000, line: 354_000, passed: false, best: null, bestUnrecorded: true },
      { signal: 'guides', value: 0, median: 4, line: 1, passed: false, best: null, bestUnrecorded: true },
    ],
  },
  languages: [],
};

/**
 * A church the surroundings tier kept out, with the best place within 150 km
 * by each test as the run kept it: a fixture's figures, the kind's best in the
 * world Hagia Sophia, 2,200 km off.
 */
const SACRA_DI_SAN_MICHELE: AdmissionFigures = {
  decision: { admitted: true, tier: 'surroundings', reason: 'admitted-surroundings' },
  world: {
    tests: [
      { signal: 'editions', value: 28, line: 34, passed: false, best: { value: 180, name: 'Hagia Sophia' } },
      { signal: 'readers', value: 61_000, line: 147_700, passed: false, best: { value: 6_500_000, name: 'Hagia Sophia' } },
    ],
    named: { guide: true, guides: 3, atlas: null, atlasUrl: null, heritage: null, readersLine: 24_927, passed: false },
    year: '2025-11 to 2026-10',
  },
  nearby: {
    read: 'read', radiusKm: 150, best: 10, neighbours: 380, tooFew: null, along: false, minimums: [],
    tests: [
      { signal: 'editions', value: 28, median: 41, line: 41, passed: false, best: { value: 64, name: 'Mole Antonelliana' }, bestUnrecorded: false },
      { signal: 'readers', value: 61_000, median: 120_000, line: 180_000, passed: false, best: { value: 912_000, name: 'Mole Antonelliana' }, bestUnrecorded: false },
      { signal: 'guides', value: 3, median: 6, line: 1.5, passed: true, best: { value: 14, name: 'Basilica of Superga' }, bestUnrecorded: false },
    ],
  },
  languages: [],
};

function renderTests(figures: AdmissionFigures | undefined, name: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RuleTests summary={<span>The claim</span>} figures={figures} name={name} membershipId={31} />
    </QueryClientProvider>,
  );
}

describe("a kind's rule as tests", () => {
  it('opens under the claim from the start, and folds away', () => {
    renderTests(CATHEDRAL_SQUARE, 'Cathedral Square');

    const toggle = screen.getByRole('button', { name: 'Hide the rule’s tests' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('The claim')).toBeInTheDocument();
    expect(screen.getByText('Fame in the world')).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show the rule’s tests' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Fame in the world')).toBeNull();
    expect(screen.getByText('The claim')).toBeInTheDocument();
  });

  it('says each world test against its line and the kind\'s best, the one passed ticked', () => {
    renderTests(CATHEDRAL_SQUARE, 'Cathedral Square');

    expect(screen.getByText('Wikipedia languages: 15, line 15, passed. The best known of the kind, Red Square (Moscow), has 99.'))
      .toBeInTheDocument();
    expect(screen.getByText(
      'Readers a year: 24,820, line 43,243. The best known of the kind, Avenue des Champs-Élysées, has 758,432.',
    )).toBeInTheDocument();
    expect(screen.getByText('line 43,243')).toBeInTheDocument();
    expect(screen.getByText('Readers are counted from November 2025 to October 2026.')).toBeInTheDocument();
    expect(screen.getByText('Fame nearby: not needed for this decision')).toBeInTheDocument();
  });

  it('lists the Wikipedia languages, each in its own words and linking its article', () => {
    renderTests(CATHEDRAL_SQUARE, 'Cathedral Square');

    fireEvent.click(screen.getByRole('button', { name: '15 Wikipedia languages, the articles about Cathedral Square' }));
    const list = screen.getByRole('dialog', { name: 'Wikipedia in 15 languages' });
    const links = within(list).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Deutsch', 'English', 'Русский']);
    expect(within(list).getByRole('link', { name: 'Русский' }))
      .toHaveAttribute('href', new URL('https://ru.wikipedia.org/wiki/Соборная_площадь_(Москва)').href);
    expect(within(list).getByRole('link', { name: 'Русский' })).toHaveAttribute('lang', 'ru');
  });

  it('shows whether a guide or a list names it as boxes, the guides counted even at none, Atlas Obscura unasked as no answer', () => {
    renderTests(CATHEDRAL_SQUARE, 'Cathedral Square');

    expect(screen.getByRole('button', { name: '0 Wikivoyage editions, the Wikivoyage articles about Cathedral Square' }))
      .toHaveTextContent('0 ▾');
    // Not asked is a dash in the box, never the empty box of a "no".
    expect(screen.getByText('Atlas Obscura: not asked').previousElementSibling).toHaveTextContent('–');
    expect(screen.getByRole('button', { name: 'when Atlas Obscura is asked' })).toBeInTheDocument();
    expect(screen.getByText('Readers with a guide or list: 24,820, at least 10,715, passed. The best known of the kind, Avenue des Champs-Élysées, has 758,432.')).toBeInTheDocument();
    expect(screen.getByText('Guide or list + readership').parentElement?.firstElementChild).toHaveTextContent('–');
    expect(screen.getByText('Readers with a guide or list').parentElement?.firstElementChild).toHaveTextContent('✓');
    // Squares & streets reads no World Heritage mark.
    expect(screen.queryByText('On the World Heritage List')).toBeNull();
  });

  it('opens the guides at 0 as no edition, never as a yes read from older data', async () => {
    vi.mocked(fetchGuideArticles).mockResolvedValue({ item: 'Q2570082', articlesKept: true, articles: [], truncated: false });
    renderTests(CATHEDRAL_SQUARE, 'Cathedral Square');

    fireEvent.click(screen.getByRole('button', { name: '0 Wikivoyage editions, the Wikivoyage articles about Cathedral Square' }));
    expect(await screen.findByText('No Wikivoyage edition uses it.')).toBeInTheDocument();
  });

  it('never says no edition beside a count over 0 the run read as no guide', async () => {
    vi.mocked(fetchGuideArticles).mockResolvedValue({ item: 'Q2570082', articlesKept: false, articles: [], truncated: false });
    renderTests({
      ...CATHEDRAL_SQUARE,
      world: { ...CATHEDRAL_SQUARE.world!, named: { ...CATHEDRAL_SQUARE.world!.named, guide: false, guides: 3 } },
    }, 'Cathedral Square');

    fireEvent.click(screen.getByRole('button', { name: '3 Wikivoyage editions, the Wikivoyage articles about Cathedral Square' }));
    expect(await screen.findByText(/The articles are not listed yet\./)).toBeInTheDocument();
    expect(screen.queryByText('No Wikivoyage edition uses it.')).toBeNull();
  });

  it('ticks a guide that uses the place and links the Atlas Obscura page that lists it', () => {
    renderTests({
      ...CATHEDRAL_SQUARE,
      world: {
        ...CATHEDRAL_SQUARE.world!,
        named: {
          ...CATHEDRAL_SQUARE.world!.named, guide: true, guides: 3, atlas: true,
          atlasUrl: 'https://www.atlasobscura.com/places/piazza-san-marco', passed: true,
        },
      },
    }, 'Piazza San Marco');

    expect(screen.getByRole('button', { name: '3 Wikivoyage editions, the Wikivoyage articles about Piazza San Marco' }))
      .toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Atlas Obscura lists it ↗' }))
      .toHaveAttribute('href', 'https://www.atlasobscura.com/places/piazza-san-marco');
    expect(screen.getByText(/A Wikivoyage guide uses it/).parentElement).toHaveTextContent(/, yes$/);
  });

  it('shows a refusal short of every line, nearby against the best within 150 km', () => {
    renderTests(AQUA_CLAUDIA, 'Aqua Claudia');

    expect(screen.getByText('Fame nearby, against the 10 best places within 150 km')).toBeInTheDocument();
    expect(screen.getByText('Wikivoyage guides: 0, line 1. The median of the 10 best is 4. The best known within 150 km is not recorded yet.'))
      .toBeInTheDocument();
    expect(screen.getByText('Readers a year: 45,185, line 354,000. The median of the 10 best is 236,000. The best known within 150 km is not recorded yet.'))
      .toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Show 1\. world selection figures: / }));
    expect(screen.getByText('On the World Heritage List')).toBeInTheDocument();
    expect(screen.getByText('Atlas Obscura lists it')).toBeInTheDocument();
  });

  it('draws a nearby strip to the best place within the radius, never the kind\'s best in the world', () => {
    renderTests(SACRA_DI_SAN_MICHELE, 'Sacra di San Michele');
    fireEvent.click(screen.getByRole('button', { name: 'Expand all figures' }));

    expect(screen.getByText('Wikipedia languages: 28, line 41. The median of the 10 best is 41. The best known within 150 km, Mole Antonelliana, has 64.'))
      .toBeInTheDocument();
    expect(screen.getByText('Wikivoyage guides: 3, line 1.5, passed. The median of the 10 best is 6. The best known within 150 km, Basilica of Superga, has 14.'))
      .toBeInTheDocument();
    // Hagia Sophia ends the world strips, and no nearby sentence names it.
    expect(screen.getAllByText('Hagia Sophia')).toHaveLength(3);
    expect(screen.queryAllByText(/within 150 km, Hagia Sophia/)).toEqual([]);
    // The median is marked beside the line, on its own row.
    expect(screen.getByText('median 41')).toBeInTheDocument();
    expect(screen.getByText('median 120,000')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'how the strips are drawn' })).toHaveLength(2);
    // Every strip ends at its best, so no best is marked along one.
    expect(screen.queryAllByText(/^best /)).toEqual([]);
  });

  it('marks the best nearby on the strip where the line carries the strip past it', () => {
    // Around a place among equally well-read neighbours, readers' line, half again their median, stands over the best of them.
    const flat = { ...SACRA_DI_SAN_MICHELE, nearby: { ...SACRA_DI_SAN_MICHELE.nearby!, tests: [
      { signal: 'readers' as const, value: 61_000, median: 120_000, line: 180_000, passed: false,
        best: { value: 130_000, name: 'Mole Antonelliana' }, bestUnrecorded: false },
    ] } };
    renderTests(flat, 'Sacra di San Michele');
    fireEvent.click(screen.getByRole('button', { name: 'Expand all figures' }));

    expect(screen.getByText('best 130,000')).toBeInTheDocument();
    expect(screen.getByText('line 180,000')).toBeInTheDocument();
  });

  it('says the best nearby was not recorded where the run kept none, and borrows no place for it', () => {
    renderTests(AQUA_CLAUDIA, 'Aqua Claudia');

    fireEvent.click(screen.getByRole('button', { name: 'Expand all figures' }));
    expect(screen.getAllByText('Best nearby not recorded yet')).toHaveLength(3);
    // The world strip's end is the world's, and appears on no nearby row.
    expect(screen.getAllByText('Louvre Museum')).toHaveLength(1);
  });

  it('keeps the failed world step and all its figures independently reopenable', () => {
    renderTests(AQUA_CLAUDIA, 'Aqua Claudia');
    expect(screen.getByText('Continued to nearby')).toBeInTheDocument();
    expect(screen.queryByText('line 147,700')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand all figures' }));
    fireEvent.click(screen.getByRole('button', { name: /^Hide 1\. world selection figures: / }));
    expect(screen.getByText('Continued to nearby')).toBeInTheDocument();
    expect(screen.queryByText('line 147,700')).toBeNull();
    expect(screen.getByText('line 354,000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Show 1\. world selection figures: / }));
    expect(screen.getByText('line 147,700')).toBeInTheDocument();
    expect(screen.getByText('at least 24,927')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0 Wikivoyage editions, the Wikivoyage articles about Aqua Claudia' })).toBeInTheDocument();
  });

  it('separates all mandatory minimums from alternative comparisons and marks the guide route', () => {
    renderTests({
      ...AQUA_CLAUDIA,
      decision: { admitted: true, tier: 'surroundings', reason: 'admitted-surroundings' },
      nearby: {
        ...AQUA_CLAUDIA.nearby!,
        minimums: [
          { signal: 'editions', value: 24, line: null, result: 'passed' },
          { signal: 'readers', value: 45_185, line: null, result: 'passed' },
        ],
        tests: AQUA_CLAUDIA.nearby!.tests.map(test => test.signal === 'guides' ? { ...test, value: 2, passed: true } : test),
      },
    }, 'Nearby candidate');
    expect(screen.getByText('Required minimums: ALL must pass')).toBeInTheDocument();
    expect(screen.getByText('Comparison with neighbours: any ONE must pass')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand all figures' }));
    expect(screen.getAllByText('Passed before comparison. The numeric minimum was not saved.')).toHaveLength(2);
    expect(screen.getByText('Qualifying route')).toBeInTheDocument();
    expect(screen.getByText('Wikivoyage guides: 2, line 1, passed. The median of the 10 best is 4. The best known within 150 km is not recorded yet.')).toBeInTheDocument();
    expect(screen.queryByText('at least 3,000')).toBeNull();
  });

  it('folds a passed minimum with no saved value as not recorded, and names the stage outcome', () => {
    renderTests({
      ...AQUA_CLAUDIA,
      nearby: {
        ...AQUA_CLAUDIA.nearby!,
        minimums: [
          { signal: 'editions', value: null, line: 2, result: 'passed' },
          { signal: 'readers', value: null, line: null, result: 'notRead' },
        ],
      },
    }, 'Nearby candidate');
    expect(screen.getByText('Wikipedia languages: not recorded, minimum 2 AND Readers a year: not checked, minimum not saved')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^(Show|Hide) required minimums: all must pass figures: Passed$/ })).toHaveAccessibleDescription(/not recorded, minimum 2/);
  });

  it('shows saved successful minimums on the strips', () => {
    renderTests({
      ...AQUA_CLAUDIA,
      nearby: {
        ...AQUA_CLAUDIA.nearby!,
        minimums: [
          { signal: 'editions', value: 24, line: 2, result: 'passed' },
          { signal: 'readers', value: 45_185, line: 2728, result: 'passed' },
        ],
      },
    }, 'Nearby candidate');
    fireEvent.click(screen.getByRole('button', { name: 'Expand all figures' }));
    expect(screen.getByText('at least 2')).toBeInTheDocument();
    expect(screen.getByText('at least 2,728')).toBeInTheDocument();
    expect(screen.getAllByText('Minimum passed.')).toHaveLength(2);
    expect(screen.queryByText(/numeric minimum was not saved/)).toBeNull();
  });

  it('shows the saved failed minimum and distinguishes an unreached check from a failed one', () => {
    renderTests({
      ...AQUA_CLAUDIA,
      decision: { admitted: false, tier: 'surroundings', reason: 'under-surroundings-editions' },
      nearby: { ...AQUA_CLAUDIA.nearby!, tests: [], minimums: [
        { signal: 'editions', value: 1, line: 2, result: 'failed' },
        { signal: 'readers', value: null, line: null, result: 'notRead' },
      ] },
    }, 'Candidate below the language minimum');
    expect(screen.getByText('Stopped at a minimum')).toBeInTheDocument();
    expect(screen.getByText('at least 2')).toBeInTheDocument();
    expect(screen.getByText('Minimum Readers a year: not checked.')).toBeInTheDocument();
    expect(screen.queryByText('Comparison with neighbours: any ONE must pass')).toBeNull();
  });

  it('is the claim alone until the figures come, and for a kind with no tiers', () => {
    const { unmount } = renderTests(undefined, 'Aqua Claudia');
    expect(screen.getByText('The claim')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /the rule’s tests/ })).toBeNull();
    unmount();
    renderTests({ decision: { admitted: false, tier: null, reason: null }, world: null, nearby: null, languages: [] }, 'Aqua Claudia');
    expect(screen.queryByRole('button', { name: /the rule’s tests/ })).toBeNull();
  });
});

describe('why an arrival is asked, in its table\'s cell (#2184)', () => {
  it('says the rule\'s own words where its run recorded them', () => {
    expect(admissionClaim('In as one of the best known places around it.', CATHEDRAL_SQUARE))
      .toBe('In as one of the best known places around it.');
  });

  it('else names the world test it passed, with no figure', () => {
    // Cathedral Square: 15 Wikipedia languages on the line of 15.
    expect(admissionClaim(undefined, CATHEDRAL_SQUARE)).toBe('Known worldwide: written about in enough Wikipedia languages.');
  });

  it('else says a museum is in for the famous works it holds', () => {
    // The Frick Collection, in Art Museums, which reads no world tests: 9 famous works.
    expect(admissionClaim(undefined, { decision: { admitted: false, tier: null, reason: null }, world: null, nearby: null, languages: [] }, { works: 9 })).toBe('In for the famous works it holds.');
  });

  it('else says it waits for a first look, as every arrival does, and never a reason a refused place\'s figures would give', () => {
    expect(admissionClaim(undefined, undefined)).toBe(FIRST_LOOK);
    expect(admissionClaim(undefined, AQUA_CLAUDIA)).toBe(FIRST_LOOK);
    expect(admissionClaim(undefined, undefined, { works: 0 })).toBe(FIRST_LOOK);
  });

  it('says nothing while the figures that may say it are read, so the cell does not change its mind', () => {
    expect(admissionClaim(undefined, undefined, { reading: true })).toBeNull();
  });
});
