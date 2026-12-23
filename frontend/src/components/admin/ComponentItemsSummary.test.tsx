/**
 * A World Heritage run's components and their Wikidata items, read in the run's
 * details (#1269): the count, the ambiguous references, the sites left short.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ComponentItemsSummary } from './ComponentItemsSummary';

describe('the components summary of a run', () => {
  it('says how many resolved, which references were ambiguous, and which sites were left short', () => {
    render(<ComponentItemsSummary items={{
      resolved: 3948,
      total: 6354,
      failedSites: 0,
      ambiguous: [{ site: '1187', ref: '1187-023', items: ['Q64462276', 'Q64462277'] }],
      unresolvedSites: [{ site: '1718', name: 'Frontiers of the Roman Empire – Dacia', resolved: 0, total: 277 }],
    }} />);

    expect(screen.getByText('3,948 of 6,354 components resolved to an item of their own.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Q64462277' }).getAttribute('href')).toBe('https://www.wikidata.org/wiki/Q64462277');
    expect(screen.getByText('Frontiers of the Roman Empire – Dacia: 0 of 277')).toBeTruthy();
  });

  it('names each component whose number Wikidata gives to another part, beside the item that has it', () => {
    render(<ComponentItemsSummary items={{
      resolved: 3948, total: 6354, failedSites: 0, ambiguous: [], unresolvedSites: [],
      notBelieved: [
        { site: '1215', ref: '1215-004', name: 'Trewavas (A3ii)', item: 'Q64810745', label: 'Wendron Mining District' },
        { site: '1448', ref: '1448rev-003', name: 'Chuh-Nuur Lake cluster', item: 'Q64787655', label: null },
      ],
    }} />);

    expect(screen.getByText('2 components left without an item, because Wikidata gives their number to another part of the site:')).toBeTruthy();
    expect(screen.getAllByRole('row').map(row => row.textContent)).toEqual([
      'NumberComponentItem with this number on Wikidata',
      '1215-004Trewavas (A3ii)Wendron Mining District',
      '1448rev-003Chuh-Nuur Lake clusterQ64787655',
    ]);
    expect(screen.getByRole('link', { name: 'Wendron Mining District' }).getAttribute('href'))
      .toBe('https://www.wikidata.org/wiki/Q64810745');
  });

  it('names apart the components whose number is on an item refused for them', () => {
    render(<ComponentItemsSummary items={{
      resolved: 3948, total: 6354, failedSites: 0, ambiguous: [], unresolvedSites: [],
      notBelieved: [
        { site: '1215', ref: '1215-004', name: 'Trewavas (A3ii)', item: 'Q64810745', label: 'Wendron Mining District' },
        { site: '1660', ref: '1660-004', name: 'Trelleborg', item: 'Q2451282', label: 'Trelleborg', refused: true },
      ],
    }} />);

    expect(screen.getByText('1 component left without an item, because Wikidata gives its number to another part of the site:')).toBeTruthy();
    expect(screen.getByText('1 component left without an item, because the item with its number on Wikidata was refused for it or taken back:')).toBeTruthy();
    const [another, refused] = screen.getAllByRole('table');
    expect(another.textContent).toContain('1215-004Trewavas (A3ii)Wendron Mining District');
    expect(another.textContent).not.toContain('1660-004');
    expect(refused.textContent).toContain('1660-004TrelleborgTrelleborg');
  });

  it('says nothing of such numbers for a run that found none, or ran before they were read', () => {
    const items = { resolved: 1, total: 1, failedSites: 0, ambiguous: [], unresolvedSites: [] };
    const { rerender } = render(<ComponentItemsSummary items={items} />);
    expect(screen.queryByRole('table')).toBeNull();
    rerender(<ComponentItemsSummary items={{ ...items, notBelieved: [] }} />);
    expect(screen.queryByRole('table')).toBeNull();
  });
});
