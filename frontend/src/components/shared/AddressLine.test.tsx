import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AddressLine } from './AddressLine';

afterEach(() => vi.unstubAllGlobals());

describe('AddressLine (ADR-0312)', () => {
  it('copies the line as it is shown, by a button named for it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<AddressLine place={{}} details={{ address: { text: 'набережная реки Мойки 12', text_en: 'Moyka Embankment 12', from_map: true } }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy the address Moyka Embankment 12' }));
    expect(writeText).toHaveBeenCalledWith('Moyka Embankment 12');
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });

  it('says the address in English where there is one, and as it is written there otherwise', () => {
    const { rerender } = render(<AddressLine place={{}} details={{ address: { text: 'ნიკო ფიროსმანის ქუჩა 29', text_en: 'Niko Pirosmani Street 29', from_map: true } }} />);
    expect(screen.getByText('Niko Pirosmani Street 29')).toBeInTheDocument();
    rerender(<AddressLine place={{}} details={{ address: { text: 'Галерная улица 53', from_map: true } }} />);
    expect(screen.getByText('Галерная улица 53')).toBeInTheDocument();
  });

  it('opens with a capital, but for Georgian, which has none', () => {
    const { rerender } = render(<AddressLine place={{}} details={{ address: { text: 'набережная реки Мойки 12', from_map: true } }} />);
    expect(screen.getByText('Набережная реки Мойки 12')).toBeInTheDocument();
    rerender(<AddressLine place={{}} details={{ address: { text: 'ტიციან ტაბიძის ქუჩა 5', from_map: true } }} />);
    expect(screen.getByText('ტიციან ტაბიძის ქუჩა 5')).toBeInTheDocument();
  });

  it('is shown exactly as a curator typed it, markup and small first letter too (#1193)', () => {
    render(<AddressLine place={{}} details={{ address: { text: 'c/o <b>Freud</b>, Berggasse 19' }, address_typed: true }} />);
    expect(screen.getByText('c/o <b>Freud</b>, Berggasse 19')).toBeInTheDocument();
  });

  it('is not said of a place shown where it stood in a past year, since the address is today\'s', () => {
    const { container } = render(<AddressLine place={{ stood_at: { longitude: 13.38, latitude: 52.52 } }} details={{ address: { text: 'Am Kupfergraben 5' } }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('draws nothing for a place with none, nor before the place is read', () => {
    const { container, rerender } = render(<AddressLine place={{}} details={{}} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<AddressLine place={{}} details={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
