import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';

vi.mock('../../hooks/useNavigation', () => ({
  useNavigation: () => ({ selectedWorldView: { id: 2, name: 'Administrative', isDefault: false }, isCustomWorldView: true }),
}));

import { OtherRegionsLine } from './OtherRegionsLine';

const region = (id: number, name: string, parent_region_id: number | null, world_view_id = 2) =>
  ({ id, name, parent_region_id, world_view_id, world_view_name: 'Administrative' });

const EUROPE = region(2428, 'Europe', null);
const TUNNEL = [
  region(2576, 'Auvergne-Rhône-Alpes', 2575), EUROPE, region(2575, 'France', 2428), region(2650, 'Italy', 2428),
  region(2669, "Valle d'Aosta", 2650), region(90, 'Alps', null, 7),
];

function Address() {
  const { pathname } = useLocation();
  return <output>{pathname}</output>;
}

const show = (path: string, regions = TUNNEL) => render(
  <MemoryRouter initialEntries={[path]}>
    <div data-testid="line"><OtherRegionsLine place={{ id: 19110, name: 'Mont Blanc Tunnel' }} regions={regions} /></div>
    <Address />
  </MemoryRouter>,
);

describe('OtherRegionsLine', () => {
  it('names the smallest other region with the one above it, and opens the place there', () => {
    show('/wv/2/r/2576/e/19110');
    expect(screen.getByTestId('line')).toHaveTextContent(/^Also in Valle d'Aosta \(Italy\)$/);
    fireEvent.click(screen.getByRole('button', { name: "Valle d'Aosta" }));
    expect(screen.getByRole('status')).toHaveTextContent('/wv/2/r/2669-valle-d-aosta/e/19110-mont-blanc-tunnel');
  });

  it('names every one from a region that holds them all', () => {
    show('/wv/2/r/2428/e/19110');
    expect(screen.getByTestId('line')).toHaveTextContent("Lies in Auvergne-Rhône-Alpes (France); Valle d'Aosta (Italy)");
  });

  it('keeps the region in brackets to its own names, from a country that holds only some', () => {
    show('/wv/2/r/2575/e/19110');
    expect(screen.getByTestId('line')).toHaveTextContent(/^Lies in Auvergne-Rhône-Alpes; Valle d'Aosta \(Italy\)$/);
  });

  it('leaves out the region above where the reader is in it', () => {
    const shirakami = [region(1, 'Akita', 3), region(2, 'Aomori', 3), region(3, 'Japan', null)];
    show('/wv/2/r/1/e/19110', shirakami);
    expect(screen.getByTestId('line')).toHaveTextContent(/^Also in Aomori$/);
  });

  it('says the region above several once', () => {
    const reef = [region(1, 'Cook', 3), region(2, 'Mackay', 3), region(3, 'Queensland', 4), region(4, 'Australia', null)];
    show('/wv/2/r/4/e/19110', reef);
    expect(screen.getByTestId('line')).toHaveTextContent(/^Lies in Cook, Mackay \(Queensland\)$/);
  });

  it('says nothing of a place in one region', () => {
    show('/wv/2/r/2669/e/19110', TUNNEL.filter(({ id }) => [2428, 2650, 2669].includes(id)));
    expect(screen.getByTestId('line')).toBeEmptyDOMElement();
  });
});
