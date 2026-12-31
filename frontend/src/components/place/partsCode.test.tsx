import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { PointCardProps } from '../shared/PointCard';
import { PartCard } from './partsCode';

const code = vi.hoisted(() => ({ fails: true }));
vi.mock('../../utils/codeAhead', async (importOriginal) => {
  const { codeAhead } = await importOriginal<typeof import('../../utils/codeAhead')>();
  return { codeAhead: () => codeAhead(() => code.fails
    ? Promise.reject(new Error('gone'))
    : Promise.resolve({ PointCard: ({ pointId }: { pointId: number }) => <button type="button">{`Part ${pointId}`}</button> })) };
});

it('leaves a way back to the place where the card of a part could not be fetched, and asks again for another part', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const onBack = vi.fn();
  const card = (pointId: number) => <PartCard {...({ object: { name: 'Pile Dwellings' }, pointId, onBack } as unknown as PointCardProps)} />;
  const { rerender } = render(card(1));
  expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Pile Dwellings' }));
  expect(onBack).toHaveBeenCalledTimes(1);
  code.fails = false;
  rerender(card(2));
  const step = await screen.findByRole('button', { name: 'Part 2' });
  // A step to the next part keeps the card, and the focus in it.
  rerender(card(3));
  expect(screen.getByRole('button', { name: 'Part 3' })).toBe(step);
});
