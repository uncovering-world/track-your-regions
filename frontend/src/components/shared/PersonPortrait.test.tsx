import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { PersonPortrait as Portrait } from '../../api/experiences';
import { PersonPortrait } from './PersonPortrait';

const portrait = (file: string, credit: Partial<Portrait['image_credit']> = {}): Portrait => ({
  image_url: `http://commons.wikimedia.org/wiki/Special:FilePath/${file}`,
  image_credit: {
    author: 'Atelier Jacobi', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    detailsUrl: `https://commons.wikimedia.org/wiki/File:${file}`, attributionRequired: true, ...credit,
  },
});
const KAFKA = portrait('Kafka.jpg');
const picture = (container: HTMLElement) => container.querySelector('img');
const credit = () => screen.queryByRole('button', { name: /^Picture credit: © Atelier Jacobi/ });

describe('PersonPortrait', () => {
  it('shows the initials until the picture has arrived, and its credit only then', () => {
    const { container } = render(<PersonPortrait name="Franz Kafka" portrait={KAFKA} />);
    const img = picture(container)!;
    expect(img.getAttribute('src')).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Kafka.jpg?width=120');
    expect(img.getAttribute('alt')).toBe('');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(container.textContent).toBe('FK');
    expect(credit()).toBeNull();

    fireEvent.load(img);
    expect(container.textContent).toBe('©');
    expect(credit()).not.toBeNull();
  });

  it('shows the initials of a person with no picture, and asks for none', () => {
    const { container } = render(<PersonPortrait name="Franz Kafka" portrait={undefined} />);
    expect(container.textContent).toBe('FK');
    expect(picture(container)).toBeNull();
  });

  it('goes back to the initials where the picture did not load, with no credit, and tries the next person\'s', () => {
    const { container, rerender } = render(<PersonPortrait name="Franz Kafka" portrait={KAFKA} />);
    fireEvent.error(picture(container)!);
    expect(picture(container)).toBeNull();
    expect(container.textContent).toBe('FK');
    rerender(<PersonPortrait name="Franz Schubert" portrait={portrait('Schubert.jpg')} />);
    expect(container.textContent).toBe('FS');
    expect(picture(container)?.getAttribute('src')).toContain('Schubert.jpg');
  });

  it('draws nothing from an address the product may not draw from', () => {
    const { container } = render(<PersonPortrait name="Franz Kafka" portrait={{ ...KAFKA, image_url: 'https://example.org/kafka.jpg' }} />);
    expect(picture(container)).toBeNull();
    expect(container.textContent).toBe('FK');
  });

  it('shows no credit where the licence asks for none', () => {
    const { container } = render(<PersonPortrait name="Franz Kafka" portrait={portrait('Kafka.jpg', { license: 'Public domain', attributionRequired: false })} />);
    fireEvent.load(picture(container)!);
    expect(container.textContent).toBe('');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens the credit from its badge, and tells what it stands on nothing of the click', () => {
    const under = vi.fn();
    const { container } = render(<div onClick={under}><PersonPortrait name="Franz Kafka" portrait={KAFKA} /></div>);
    fireEvent.load(picture(container)!);
    fireEvent.click(credit()!);
    expect(screen.getByRole('link', { name: 'Atelier Jacobi' }).getAttribute('href')).toBe('https://commons.wikimedia.org/wiki/File:Kafka.jpg');
    expect(under).not.toHaveBeenCalled();
  });
});
