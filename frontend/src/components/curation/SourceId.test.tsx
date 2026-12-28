/**
 * Tests for the id a source knows an object by.
 *
 * A chip that only copies the id leaves a curator holding `Q1662392` with nowhere
 * to take it. What is worth pinning is where each kind of
 * id opens — the item for a Wikidata id, the source's own page for a World
 * Heritage number — and that an id nothing names keeps the copy affordance
 * rather than gaining a link to nowhere.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SourceId, sourceIdHref, worldHeritagePartsHref } from './SourceId';

describe('sourceIdHref', () => {
  it('opens the item for a Wikidata id, whatever the source page is', () => {
    // The Louvre's website is the museum's own, not a page about the id.
    expect(sourceIdHref('Q19675', 'https://www.louvre.fr/zh-hans'))
      .toBe('https://www.wikidata.org/wiki/Q19675');
    expect(sourceIdHref('Q19675', null)).toBe('https://www.wikidata.org/wiki/Q19675');
  });

  it('opens the source page for an id that page names', () => {
    // Every World Heritage row: the Centre's id, and the portal page of that id.
    expect(sourceIdHref('738', 'https://whc.unesco.org/en/list/738'))
      .toBe('https://whc.unesco.org/en/list/738');
    expect(sourceIdHref('738', 'https://whc.unesco.org/en/list/738/'))
      .toBe('https://whc.unesco.org/en/list/738/');
  });

  it('opens nothing for an id the source page does not name', () => {
    // A path segment, not a substring: the page of site 7380 is not the page of 738.
    expect(sourceIdHref('738', 'https://whc.unesco.org/en/list/7380')).toBeNull();
    // A page that is about the object but not about the id is the object's own
    // site, and the chip says how the *source* knows the object.
    expect(sourceIdHref('738', 'https://example.org/about')).toBeNull();
    expect(sourceIdHref('738', null)).toBeNull();
    expect(sourceIdHref('738', undefined)).toBeNull();
  });

  it('refuses a source page that is not a safe link', () => {
    expect(sourceIdHref('738', 'javascript:alert(738)')).toBeNull();
    expect(sourceIdHref('738', '/en/list/738')).toBeNull();
  });
});

describe('SourceId', () => {
  it('links a Wikidata id to its item, with the id to copy beside it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    // Defined, not assigned: the test DOM gives `navigator.clipboard` a getter
    // and no setter, so an assignment throws.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    render(<SourceId id="Q1662392" kind="Art Museums" sourcePage="https://www.peramuseum.org" />);

    const link = screen.getByRole('link', { name: 'Q1662392' });
    expect(link).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q1662392');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    fireEvent.click(screen.getByRole('button', { name: 'Copy Q1662392' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Q1662392'));
  });

  it("builds the list's table of a property's parts from its number alone (#2183)", () => {
    // The property's page names no component; the table does. Western Tien-Shan's
    // front page names "Mount Chatkal" alone, its maps page every part.
    expect(worldHeritagePartsHref('1490')).toBe('https://whc.unesco.org/en/list/1490/maps/');
    // A component's reference carries its property's number; an inscription extended or
    // revised carries a suffix on it (829ter-001), and its table is under the number alone.
    expect(worldHeritagePartsHref('1209-002')).toBe('https://whc.unesco.org/en/list/1209/maps/');
    expect(worldHeritagePartsHref('829ter-001')).toBe('https://whc.unesco.org/en/list/829/maps/');
    expect(worldHeritagePartsHref('1192bis')).toBe('https://whc.unesco.org/en/list/1192/maps/');
    // The property's page on the list names the number too: what a row whose own id is a
    // Wikidata item still carries.
    expect(worldHeritagePartsHref('https://whc.unesco.org/en/list/1209')).toBe('https://whc.unesco.org/en/list/1209/maps/');
    expect(worldHeritagePartsHref('http://whc.unesco.org/en/list/710/')).toBe('https://whc.unesco.org/en/list/710/maps/');
    for (const other of ['Q1662392', 'part:7546', '1490/maps', 'https://whc.unesco.org/en/about/', 'https://example.org/en/list/1209', '', null, undefined]) {
      expect(worldHeritagePartsHref(other)).toBeNull();
    }
  });

  it('links a World Heritage id to its portal page', () => {
    render(<SourceId id="738" kind="UNESCO World Heritage Sites" sourcePage="https://whc.unesco.org/en/list/738" />);

    expect(screen.getByRole('link', { name: '738' }))
      .toHaveAttribute('href', 'https://whc.unesco.org/en/list/738');
    expect(screen.getByRole('button', { name: 'Copy 738' })).toBeInTheDocument();
  });

  it('keeps an id nothing names as text to copy, and links it nowhere', () => {
    render(<SourceId id="manual-12" kind="Art Museums" />);

    expect(screen.queryByRole('link')).toBeNull();
    // The id is selectable text, with the one copy control beside it (#1190).
    expect(screen.getByText('manual-12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy manual-12' })).toBeInTheDocument();
  });

  it.each(['manual-12', 'Q637248'])('has room to press the copy of %s, on a line no taller for it', (id) => {
    render(<SourceId id={id} kind="Art Museums" />);

    // A `Stack` with `spacing` alone takes its children's margins off.
    expect(getComputedStyle(screen.getByRole('button', { name: `Copy ${id}` }))).toMatchObject({ padding: '6px', marginTop: '-4px', marginBottom: '-4px' });
  });
});
