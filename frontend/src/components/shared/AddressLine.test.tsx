import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AddressLine } from './AddressLine';

describe('AddressLine (ADR-0312)', () => {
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
