/**
 * Tests for a World Heritage Site's arrival card (#2648): the question it asks
 * and the facts it arrives with, beside the page they were read from.
 * Liverpool – Maritime Mercantile City arrives from Wikidata, struck off on
 * 21 July 2021; the Cathedral, Alcázar and Archivo de Indias in Seville from
 * UNESCO's page, which gives a year and no day.
 */

import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { HeritageArrivalTable, heritageArrivalQuestion } from './HeritageArrival';
import type { HeritageFacts } from '../../api/reviewQueue';

const day = (year: number, month: number | null = null, dayOfMonth: number | null = null, statement: string | null = null) =>
  ({ year, month, day: dayOfMonth, statement });

const LIVERPOOL_ITEM = { name: 'Liverpool – Maritime Mercantile City', external_id: '1150' };
const LIVERPOOL: HeritageFacts = {
  criteria: ['(ii)', '(iii)', '(iv)'],
  area_ha: 136,
  listings: [{
    from: day(2004, null, null, 'Q2021552$1A'), ended: true, until: day(2021, 7, 21, 'Q2021552$1A'), ending: 'delisted',
  }],
  // Wikidata states the stay from 2012 and leaves it open: it ends with the delisting.
  stays: [{ from: day(2012, null, null, 'Q2021552$2B'), ended: true, until: day(2021, 7, 21) }],
};

const SEVILLE_ITEM = { name: 'Cathedral, Alcázar and Archivo de Indias in Seville', external_id: '383' };
const SEVILLE: HeritageFacts = {
  criteria: ['(i)', '(ii)', '(iii)'],
  area_ha: null,
  listings: [{ from: day(1987), ended: false, until: null, ending: null }],
  stays: [],
};

const rowOf = (label: string) => screen.getByText(label).closest('tr') as HTMLElement;

describe('the question a World Heritage arrival asks', () => {
  it('asks to publish a delisted site as delisted, and says readers do not see it yet', () => {
    expect(heritageArrivalQuestion(LIVERPOOL_ITEM.name, LIVERPOOL)).toEqual({
      question: 'Publish Liverpool – Maritime Mercantile City as a delisted World Heritage Site?',
      line: 'UNESCO’s list no longer names it. Readers don’t see it until you publish.',
    });
  });

  it('asks to publish a listed site as one', () => {
    expect(heritageArrivalQuestion(SEVILLE_ITEM.name, SEVILLE).question)
      .toBe('Publish Cathedral, Alcázar and Archivo de Indias in Seville as a World Heritage Site?');
  });
});

describe('HeritageArrivalTable', () => {
  it('shows a delisted site\'s facts, read from its Wikidata page and linked', () => {
    render(<HeritageArrivalTable item={LIVERPOOL_ITEM} heritage={LIVERPOOL} />);

    expect(rowOf('On the List')).toHaveTextContent(/^On the List2004 – .*2021, removed/);
    // Every fact of a struck-off site is Wikidata's, the criteria and area too.
    for (const fact of ['On the List', 'Danger List stays', 'Inscription criteria', 'Area']) {
      expect(within(rowOf(fact)).getByRole('link', { name: 'Wikidata: Liverpool – Maritime Mercantile City' }))
        .toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q2021552');
    }

    const stays = rowOf('Danger List stays');
    expect(stays).toHaveTextContent(/2012 – .*2021/);
    expect(within(stays).getByText('Ends on the day it left the List.')).toBeInTheDocument();

    const criteria = rowOf('Inscription criteria');
    expect(criteria).toHaveTextContent('Exchange of influencesTestimony to a civilisationOutstanding of its type');
    expect(criteria).not.toHaveTextContent(/\([ivx]+\)/);
    // The core zone, never Liverpool's 750.5 ha buffer zone.
    expect(rowOf('Area')).toHaveTextContent('136 ha');
  });

  it('names UNESCO\'s page for a listed site, and says what it does not give', () => {
    render(<HeritageArrivalTable item={SEVILLE_ITEM} heritage={SEVILLE} />);

    expect(rowOf('On the List')).toHaveTextContent('Since 1987');
    expect(within(rowOf('On the List')).getByRole('link', { name: 'UNESCO: Cathedral, Alcázar and Archivo de Indias in Seville' }))
      .toHaveAttribute('href', 'https://whc.unesco.org/en/list/383');
    expect(rowOf('Area')).toHaveTextContent('Not given');
    expect(rowOf('Danger List stays')).toHaveTextContent('None');
    expect(screen.queryByText('Ends on the day it left the List.')).not.toBeInTheDocument();
  });

  it('names each fact\'s own page: a listed site\'s stay Wikidata states beside the rest from UNESCO', () => {
    // Cologne Cathedral: listed since 1996 by UNESCO, in danger 2004 to 2006 by Wikidata's Q4176.
    render(<HeritageArrivalTable item={{ name: 'Cologne Cathedral', external_id: '292' }} heritage={{
      ...SEVILLE, listings: [{ from: day(1996), ended: false, until: null, ending: null }],
      stays: [{ from: day(2004, 7, null, 'Q4176$D'), ended: true, until: day(2006, 7) }],
    }} />);
    expect(within(rowOf('Danger List stays')).getByRole('link')).toHaveAccessibleName('Wikidata: Cologne Cathedral');
    expect(within(rowOf('On the List')).getByRole('link')).toHaveAccessibleName('UNESCO: Cologne Cathedral');
    expect(within(rowOf('Inscription criteria')).getByRole('link')).toHaveAccessibleName('UNESCO: Cologne Cathedral');
  });
});

describe('the arrival\'s question', () => {
  it('says readers see the place under its other kinds, where they do', () => {
    expect(heritageArrivalQuestion('Cologne Cathedral', SEVILLE, ['Places of worship']).line)
      .toBe('Readers see it only under Places of worship until you publish.');
  });
});
