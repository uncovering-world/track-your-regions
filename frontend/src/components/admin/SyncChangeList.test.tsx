/**
 * Tests for the run changeset list.
 *
 * The default filter is the behaviour worth pinning: a run card that opens
 * showing 1200 cosmetic edits has buried the two that matter.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/admin', () => ({
  getSyncLogChanges: vi.fn(),
}));

import { getSyncLogChanges } from '../../api/admin';
import { SyncChangeList, contentsLines } from './SyncChangeList';

const mockedGet = getSyncLogChanges as unknown as ReturnType<typeof vi.fn>;

const MAJOR_CHANGE = {
  id: 1,
  experience_id: 501,
  external_id: '156',
  name_snapshot: 'Serengeti National Park',
  change_type: 'updated' as const,
  changed_fields: [
    { field: 'metadata.wikipediaUrl', old: 'Serengeti', new: 'Serengeti_National_Park', significance: 'major' as const, curatedConflict: false },
  ],
  contents: null,
  significance: 'major' as const,
  error: null,
};

function renderList() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SyncChangeList logId={9} />
    </QueryClientProvider>
  );
}

describe('SyncChangeList', () => {
  beforeEach(() => {
    mockedGet.mockReset();
    mockedGet.mockResolvedValue({ changes: [MAJOR_CHANGE], total: 1, limit: 50, offset: 0 });
  });

  it('asks for significant changes only by default', async () => {
    renderList();

    await waitFor(() => expect(mockedGet).toHaveBeenCalled());
    expect(mockedGet).toHaveBeenCalledWith(9, expect.objectContaining({ significantOnly: true }));
  });

  it('does not filter on significance, which would hide created and missing rows', async () => {
    renderList();

    await waitFor(() => expect(mockedGet).toHaveBeenCalled());
    expect(mockedGet).toHaveBeenCalledWith(9, expect.not.objectContaining({ significance: 'major' }));
  });

  it('shows the object and the field that changed', async () => {
    renderList();

    expect(await screen.findByText('Serengeti National Park')).toBeInTheDocument();
    expect(screen.getByText(/metadata\.wikipediaUrl/)).toBeInTheDocument();
    expect(screen.getByText(/Serengeti → Serengeti_National_Park/)).toBeInTheDocument();
  });

  it('drops the significance filter when the toggle is turned off', async () => {
    renderList();

    await screen.findByText('Serengeti National Park');
    fireEvent.click(screen.getByRole('checkbox', { name: /significant only/i }));

    await waitFor(() => {
      expect(mockedGet).toHaveBeenLastCalledWith(9, expect.not.objectContaining({ significantOnly: true }));
    });
  });

  it('says so when the changes cannot be loaded', async () => {
    mockedGet.mockRejectedValue(new Error('network down'));
    renderList();

    expect(await screen.findByText(/could not load/i)).toBeInTheDocument();
  });

  it('summarises long text instead of printing it', async () => {
    mockedGet.mockResolvedValue({
      changes: [{
        ...MAJOR_CHANGE,
        significance: 'minor' as const,
        changed_fields: [{
          field: 'subtitle',
          old: 'x'.repeat(340),
          new: 'y'.repeat(512),
          significance: 'minor' as const,
          curatedConflict: false,
        }],
      }],
      total: 1, limit: 50, offset: 0,
    });
    renderList();

    expect(await screen.findByText(/changed \(340 → 512 chars\)/)).toBeInTheDocument();
    expect(screen.queryByText('y'.repeat(512))).not.toBeInTheDocument();
  });

  it("names a place's makers as its card does, not as the record holds them (#2651, ADR-0320)", async () => {
    mockedGet.mockResolvedValue({
      changes: [{
        ...MAJOR_CHANGE,
        significance: 'minor' as const,
        changed_fields: [{
          field: 'makers', significance: 'minor' as const, curatedConflict: false, passedTheGate: 'maker-attribution' as const,
          old: [{ item: 'Q2746002', label: 'Sōami', role: 'architect' }],
          new: [{ item: 'Q2746002', label: 'Sōami', role: 'architect', attributed: true }],
        }],
      }],
      total: 1, limit: 50, offset: 0,
    });
    renderList();

    expect(await screen.findByText(/Architect: Sōami → Architect: Sōami \(attributed\)/)).toBeInTheDocument();
  });

  it('marks a change the curator guard refused to apply', async () => {
    mockedGet.mockResolvedValue({
      changes: [{
        ...MAJOR_CHANGE,
        changed_fields: [{
          field: 'name', old: 'ours', new: 'theirs', significance: 'major' as const,
          curatedConflict: true, held: false,
        }],
      }],
      total: 1, limit: 50, offset: 0,
    });
    renderList();

    expect(await screen.findByText(/curated/i)).toBeInTheDocument();
  });

  /** The one field line for `field`, chip included. */
  async function fieldLine(field: string): Promise<HTMLElement> {
    const label = await screen.findByText(`${field}:`);
    return label.parentElement as HTMLElement;
  }

  const HELD_ROW = {
    ...MAJOR_CHANGE,
    change_type: 'held' as const,
    changed_fields: [{
      field: 'name', old: 'what a reader sees', new: 'what the source offers',
      significance: 'major' as const, curatedConflict: false, held: true,
    }],
  };

  it('marks a field the gate held, so it cannot be read as the value now live', async () => {
    mockedGet.mockResolvedValue({ changes: [HELD_ROW], total: 1, limit: 50, offset: 0 });
    renderList();

    // Without a chip the line renders `old → new` and the held value reads as
    // the one now live — the exact opposite of the truth (#519). Asserted on the
    // field's own line rather than the page, so the row's chip a few pixels
    // above cannot satisfy it.
    const line = await fieldLine('name');
    expect(line.textContent).toContain('held');
    // And not as a curator's own edit: that word says a person's value won on
    // purpose and nothing is waiting, while a verdict is waiting on this one.
    expect(line.textContent).not.toContain('curated');
  });

  it('tells a held field apart from a curated conflict in the same row', async () => {
    mockedGet.mockResolvedValue({
      changes: [{
        ...HELD_ROW,
        changed_fields: [
          {
            field: 'name', old: 'ours', new: 'theirs', significance: 'major' as const,
            curatedConflict: true, held: false,
          },
          {
            field: 'subtitle', old: 'a', new: 'b', significance: 'minor' as const,
            curatedConflict: false, held: true,
          },
        ],
      }],
      total: 1, limit: 50, offset: 0,
    });
    renderList();

    // One field a person claimed on purpose, one nobody has looked at. Both
    // refused, and a screen that painted them alike would cost the curator the
    // difference between "I already decided this" and "this is waiting for me".
    const claimed = await fieldLine('name');
    expect(claimed.textContent).toContain('curated');
    expect(claimed.textContent).not.toContain('held');
    const held = await fieldLine('subtitle');
    expect(held.textContent).toContain('held');
    expect(held.textContent).not.toContain('curated');

    // The paint as well as the word, and this is the one decision here that a
    // screenshot overturned: painting both chips the same colour leaves a
    // mixed row like this one saying "refused" twice in the same ink, and the
    // curator loses the at-a-glance difference between "I already decided this"
    // and "this is waiting for me" — which is the whole reason for the second
    // word. Two literals rather than "they differ", so the pair cannot drift
    // together into a colour that means something else on this screen.
    const chip = (line: HTMLElement) => line.querySelector('.MuiChip-root') as HTMLElement;
    expect(chip(claimed).className).toMatch(/colorWarning/);
    expect(chip(held).className).toMatch(/colorInfo/);
  });

  it('names a held row held rather than a decision somebody took', async () => {
    mockedGet.mockResolvedValue({ changes: [HELD_ROW], total: 1, limit: 50, offset: 0 });
    renderList();

    // The row's own chip, on the header line beside the object's name — the
    // summary of what happened to it. `conflict` there would say a person had
    // already decided, and `updated` that the value is live.
    const header = (await screen.findByText('Serengeti National Park')).parentElement as HTMLElement;
    const chip = header.querySelector('.MuiChip-root') as HTMLElement;
    expect(chip.textContent).toBe('held');
    // The colour as well as the word: a change type the palette has never heard
    // of renders grey, which on this screen reads as "nothing to see" next to
    // the blue `updated` rows it is sitting among.
    expect(chip.className).toMatch(/colorWarning/);
  });

  it('does not paint a filtered reason red, since nothing failed', async () => {
    mockedGet.mockResolvedValue({
      changes: [{
        ...MAJOR_CHANGE,
        change_type: 'filtered' as const,
        significance: null,
        changed_fields: null,
        name_snapshot: 'Royal Collection',
        error: 'No coordinates after resolution — a collection rather than a museum',
      }],
      total: 1, limit: 50, offset: 0,
    });
    renderList();

    const reason = await screen.findByText(/a collection rather than a museum/i);
    // MUI maps color="error" to this class; a filter working is not a failure
    expect(reason.className).not.toMatch(/colorError/);
  });

  it('says a held row with no field and no contents holds the place\'s dates (#2865)', async () => {
    // The Historic Sanctuary of Machu Picchu: its source no longer reads 1981 as a
    // beginning, and the list is asked from the record on the review page.
    mockedGet.mockResolvedValue({
      changes: [{ ...HELD_ROW, name_snapshot: 'Historic Sanctuary of Machu Picchu', changed_fields: [], contents: null }],
      total: 1, limit: 50, offset: 0,
    });
    renderList();

    expect(await screen.findByText('Its dates wait for a curator on the review page.')).toBeInTheDocument();
  });

  it('names what a contents row gained, since it has no field rows at all', async () => {
    // Every field of the object came through, so `changed_fields` is empty and the
    // row would otherwise be a name and a chip. Which component arrived is the thing
    // the column exists to keep (ADR-0026).
    mockedGet.mockResolvedValue({
      changes: [{
        ...MAJOR_CHANGE,
        change_type: 'contents' as const,
        changed_fields: [],
        significance: null,
        contents: {
          locations: {
            added: [{ name: 'Waldsiedlung Zehlendorf', ref: '1239-006' }],
            withdrawn: [{ name: null, ref: 'Q127064' }],
            returned: [],
          },
        },
      }],
      total: 1, limit: 50, offset: 0,
    });
    renderList();

    // The nameless one falls back to its reference, which is what most components
    // carry — and a line reading "lost" with nothing after it says less than nothing.
    expect(await screen.findByText(/places: gained Waldsiedlung Zehlendorf; lost Q127064/))
      .toBeInTheDocument();
  });

  it('counts what a run rewrote by cause, instead of listing every row', () => {
    // Three points of one site whose coordinates a curator had corrected, and a
    // source still offering its own — the only way a run rewrites a point it
    // keeps, since an unclaimed move beyond ten metres is a withdrawal and an
    // arrival (ADR-0027). Three lines saying "a point moved" are three questions
    // nobody can answer separately; "3 moved" is one fact about the site.
    const moved = (ref: string) => ({
      item: { name: null, ref },
      fields: [{
        field: 'location',
        old: { lon: 4.0, lat: 49.0 },
        new: { lon: 4.0, lat: 49.02 },
        significance: 'major' as const,
        curatedConflict: false,
      }],
    });
    const lines = contentsLines({
      locations: {
        added: [], withdrawn: [], returned: [],
        changed: [
          ...['1465-001', '1465-002', '1465-006'].map(moved),
          {
            item: { name: 'Boma', ref: '1808' },
            fields: [{
              field: 'name', old: 'Boma-Badingilo', new: 'Boma–Badingilo',
              significance: 'minor' as const, curatedConflict: false,
            }],
          },
        ],
      },
    });

    expect(lines).toEqual(['places: 3 moved, 1 renamed']);
  });

  it('names who handed a work over to the venue that gained it (ADR-0102)', () => {
    const lines = contentsLines({
      treasures: {
        added: [
          { name: 'Bamberg Horseman', ref: 'Q680156',
            handed_by: 'Public art: inside Bamberg Cathedral: a work of a place of worship, not public art' },
          { name: 'Tomb of Henry II and Kunigunde', ref: null },
        ],
        withdrawn: [], returned: [],
      },
    });

    expect(lines).toEqual([
      'works: gained Bamberg Horseman (handed over by Public art: inside Bamberg Cathedral: '
      + 'a work of a place of worship, not public art), Tomb of Henry II and Kunigunde',
    ]);
  });

  it('says when only English Wikipedia\'s shelf placed a work at the venue (ADR-0166)', () => {
    const lines = contentsLines({
      treasures: {
        added: [{ name: 'Dead Sea Scrolls', ref: 'Q145780', placed_by: 'wikipedia' }],
        withdrawn: [], returned: [],
      },
    });
    expect(lines).toEqual(['works: gained Dead Sea Scrolls (placed by English Wikipedia\'s list)']);
  });

  it('counts a change a curator\'s claim refused apart from the rest', () => {
    // A different event: the source proposed something and did not get it, so the
    // number says how often it is still arguing rather than how often anything moved.
    const lines = contentsLines({
      locations: {
        added: [], withdrawn: [], returned: [],
        changed: [{
          item: { name: 'The east wing', ref: 'r1' },
          fields: [{
            field: 'location', old: { lon: 1, lat: 1 }, new: { lon: 2, lat: 2 },
            significance: 'major' as const, curatedConflict: true,
          }],
        }],
      },
    });

    expect(lines).toEqual(['places: 1 moved (1 kept over the source, claimed)']);
  });

  it('counts a change the gate held for a curator apart from the rest', () => {
    // The other refusal (ADR-0037): the source proposed an attribution for a work
    // readers can already see, and the gate kept the stored one for a curator to
    // answer. An admin reading "2 re-attributed" would take both as written.
    const lines = contentsLines({
      treasures: {
        added: [], withdrawn: [], returned: [],
        changed: [
          {
            item: { name: 'The Wine Glass', ref: 'Q782639' },
            fields: [{
              field: 'artists', old: ['Johannes Vermeer'], new: ['Jan Vermeer van Haarlem the Elder'],
              significance: 'major' as const, curatedConflict: false, held: true,
            }],
          },
          {
            item: { name: 'Borghese Gladiator', ref: 'Q1163523' },
            fields: [{
              field: 'artists', old: ['Agasias of Ephesus'], new: ['Nicolas Cordier'],
              significance: 'major' as const, curatedConflict: false, held: false,
            }],
          },
        ],
      },
    });

    expect(lines).toEqual(['works: 2 re-attributed (1 held for a curator)']);
  });

  it('tells a maker now in doubt from another maker (ADR-0320)', () => {
    const colossus = ['Francisco Goya'];
    expect(contentsLines({
      treasures: {
        added: [], withdrawn: [], returned: [],
        changed: [{
          item: { name: 'The Colossus', ref: 'Q2413468' },
          fields: [{ field: 'artists', old: colossus, new: colossus, attributed: { old: [], new: colossus }, held: false, passedTheGate: 'maker-attribution' as const }],
        }],
      },
    })).toEqual(['works: 1 changed in how sure the maker is']);
  });

  it('names each kind of contents and gives a return its own word', () => {
    // Direct rather than through a render, which is why the function is exported: the
    // integration case above drives `locations` only, and nothing else in this suite
    // asks `kindName` for the `treasures` key — a museum's row carries all three arms
    // since ADR-0044, but through this function alone. Dropping the key renders the
    // raw `treasures:` and still looks like a line.
    const lines = contentsLines({
      locations: {
        added: [], withdrawn: [], returned: [{ name: 'Hansaviertel', ref: 'Q1568081' }],
      },
      treasures: {
        added: [{ name: 'Las Meninas', ref: 'Q166257' }], withdrawn: [], returned: [],
      },
    });

    // `offered again` and not `gained`: the row and the visit hanging off it are the
    // ones from before (ADR-0022), which is the distinction the word carries.
    expect(lines).toContain('places: offered again: Hansaviertel');
    expect(lines).toContain('works: gained Las Meninas');
  });

  it('says the filter emptied the list, not that the run recorded nothing', async () => {
    // The panel only mounts this component for runs that have changeset rows,
    // so "no changes recorded" would be false here
    mockedGet.mockResolvedValue({ changes: [], total: 0, limit: 50, offset: 0 });
    renderList();

    expect(await screen.findByText(/nothing significant in this run/i)).toBeInTheDocument();
  });
});
