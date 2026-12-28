/** The name's row offers the title of the place's English article as a third name (#3476). */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ProposedField } from '../../api/reviewQueue';
import { FieldRows } from './FieldRows';
import { rowsFor } from './factRows';
import { rowsByField } from './fieldRowWords';

const NAME: ProposedField = { field: 'name', old: 'Three-year Slope', new: 'Three-year Hill' };
const SUBTITLE: ProposedField = { field: 'subtitle', old: 'street', new: 'street in Kyoto' };

function draw(proposed: ProposedField[], articleName: string | null) {
  const onUseName = vi.fn();
  const rows = rowsFor(proposed, {
    proposed, inDanger: false, dangerSince: null, imageCredit: null, experienceId: 1, place: { name: 'Three-year Slope', externalId: 'Q1' },
  });
  render(
    <FieldRows
      fields={rowsByField(rows).map(([field, fieldRows]) => ({ field: proposed.find(p => p.field === field)!, rows: fieldRows }))}
      place={{ wikidataItem: 'Q1', wikipediaUrl: null }} busy={false} articleName={articleName}
      onKeep={vi.fn()} onTake={vi.fn()} onUseName={onUseName}
    />,
  );
  return onUseName;
}

describe('the name row', () => {
  it("offers Wikipedia's title beside the two names, and gives the place that one", () => {
    const onUseName = draw([NAME, SUBTITLE], 'Sannenzaka');
    expect(screen.getByText('Sannenzaka')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use Wikipedia’s title' }));
    expect(onUseName).toHaveBeenCalledWith('Sannenzaka');
  });

  it('offers none where the title is a name on the row, or the row asks about something else', () => {
    draw([NAME], 'Three-Year Hill');
    draw([SUBTITLE], 'Sannenzaka');
    expect(screen.queryByRole('button', { name: 'Use Wikipedia’s title' })).toBeNull();
  });
});
