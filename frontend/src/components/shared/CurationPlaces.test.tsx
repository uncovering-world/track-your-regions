/**
 * The Location field of the curate dialog: what it says, and as what it opens.
 *
 * The case worth pinning first is the single place, because it is the common one
 * (1178 of 1671 objects) and the one no other surface had a row for. The dialog is
 * stubbed — it has its own test — so what is asserted is the wiring: which place
 * opens, under which object, with the region whose batch draws it, and where the
 * outcome line lands.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/experiences', () => ({
  fetchExperienceLocations: vi.fn(),
}));

vi.mock('./PointPreviewDialog', () => ({
  PointPreviewDialog: ({ name, correction }: {
    name: string;
    correction?: {
      place: { placeId: number; objectName: string; regionId?: number | null; unseen?: string; imageUrl?: string | null };
      onDone: (m: string) => void;
      onShowOutline?: () => void;
    };
  }) => (
    <div role="dialog">
      <span>{`opened ${name}`}</span>
      {correction && <span>{`unseen=${String(correction.place.unseen)}`}</span>}
      {correction && <span>{`picture=${String(correction.place.imageUrl)}`}</span>}
      {correction?.onShowOutline && <button onClick={correction.onShowOutline}>Go to the outline</button>}
      {correction && (
        <button onClick={() => correction.onDone(
          `fixed ${correction.place.placeId} of ${correction.place.objectName} in region ${correction.place.regionId}`,
        )}>
          fix
        </button>
      )}
    </div>
  ),
}));

import { CurationPlaces } from './CurationPlaces';
import { fetchExperienceLocations, type ExperienceLocationDetail, type ExperienceLocationsResponse } from '../../api/experiences';

const mockedLocations = fetchExperienceLocations as unknown as ReturnType<typeof vi.fn>;

/** A place of the object as the by-id read lists it: its id is the place (ADR-0232 decision 3). */
function place(over: Partial<ExperienceLocationDetail> = {}): ExperienceLocationDetail {
  return {
    id: 6205, experience_id: 6205, name: null, external_ref: null,
    latitude: 51.5194, longitude: -0.127, approximate: null, curated_fields: [], in_region: true, own_pin: true,
    image_url: null, image_credit: null, description: null, wikidata_item: null, wikipedia_url: null, website: null, region_path: null,
    is_part: false, unread: false, refused: false, joined_list: null,
    ...over,
  };
}

function answer(...locations: ExperienceLocationDetail[]) {
  mockedLocations.mockResolvedValue({ experienceId: 6205, experienceName: 'British Museum', totalLocations: locations.length, regionId: null, locations } satisfies ExperienceLocationsResponse);
}

function renderPlaces(
  regionId: number | null = 4,
  regionNames: string[] | null = ['Camden'],
  objectMissingSince: string | null = null,
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CurationPlaces
        experienceId={6205}
        experienceName="British Museum"
        regionId={regionId}
        regionNames={regionNames}
        objectMissingSince={objectMissingSince}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedLocations.mockReset();
});

describe('CurationPlaces', () => {
  it('reads a museum\'s one place as a Location field, and opens it to correct', async () => {
    answer(place());
    renderPlaces();

    // The coordinate and the region it is placed in, as a value beside the name field. Waited for
    // by value: the field is labelled "Location" while it loads too.
    expect(await screen.findByDisplayValue('51.5194, -0.1270 · Camden')).toBeInTheDocument();
    expect(screen.getByLabelText('Location')).toHaveValue('51.5194, -0.1270 · Camden');
    // The one place of a museum is the museum: its door reads the object's name,
    // not "Location 1" off an ordinal the source happened to give.
    fireEvent.click(screen.getByRole('button', { name: 'Move or rename British Museum' }));
    expect(screen.getByText('opened British Museum')).toBeInTheDocument();

    // The correction names this place of this object, and the region whose batch
    // draws its pin, so the marker moves on the map the dialog was opened from.
    fireEvent.click(screen.getByRole('button', { name: 'fix' }));
    expect(await screen.findByText('fixed 6205 of British Museum in region 4')).toBeInTheDocument();
  });

  it("hands the form the picture the point shows, a part's own being its row's (ADR-0156)", async () => {
    const church = 'http://commons.wikimedia.org/wiki/Special:FilePath/Church%20fixture.jpg';
    answer(place({ image_url: church, is_part: true }));
    renderPlaces();
    fireEvent.click(await screen.findByRole('button', { name: 'Move or rename British Museum' }));
    // The correction writes the part's own picture, so the form starts from it.
    expect(screen.getByText(`picture=${church}`)).toBeInTheDocument();
  });

  it("hands the form no picture for a point that is no part's, which holds none of its own (#2117)", async () => {
    answer(place());
    renderPlaces();
    fireEvent.click(await screen.findByRole('button', { name: 'Move or rename British Museum' }));
    // Absent, not null: the form then offers no picture field at all.
    expect(screen.getByText('picture=undefined')).toBeInTheDocument();
  });

  it('opens at a click anywhere on the field, and leads to the outline only where that holds the marker (#3883)', async () => {
    answer(place());
    renderPlaces();
    fireEvent.click(await screen.findByDisplayValue('51.5194, -0.1270 · Camden'));
    expect(screen.getByText('opened British Museum')).toBeInTheDocument();
    expect(screen.queryByText('Go to the outline')).not.toBeInTheDocument();
    cleanup();

    const onShowOutline = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CurationPlaces experienceId={6205} experienceName="British Museum" regionId={4} regionNames={['Camden']} onShowOutline={onShowOutline} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByDisplayValue('51.5194, -0.1270 · Camden'));
    fireEvent.click(await screen.findByText('Go to the outline'));
    expect(onShowOutline).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says on the field when the one place has been corrected', async () => {
    answer(place({ curated_fields: ['location'] }));
    renderPlaces();

    expect(await screen.findByText('pin corrected')).toBeInTheDocument();
  });

  it('folds a serial site\'s parts behind a count, and says on a row when one is corrected', async () => {
    answer(
      place({ id: 1, name: 'See', own_pin: undefined, curated_fields: ['location'] }),
      place({ id: 2, name: 'Riesi', own_pin: undefined }),
      place({ id: 3, name: 'Port', own_pin: undefined }),
    );
    renderPlaces();

    expect(await screen.findByLabelText('Places')).toHaveValue('3 places · as the source lists them');
    expect(screen.queryByRole('button', { name: 'Riesi' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show places' }));
    expect(screen.getByRole('button', { name: 'Riesi' })).toBeInTheDocument();
    expect(screen.getByText('— 51.5194, -0.1270 · pin corrected')).toBeInTheDocument();
  });

  it('caps a long list, says so, and lifts the cap on request', async () => {
    answer(...Array.from({ length: 30 }, (_, i) => place({ id: i + 1, name: `Part ${i + 1}`, own_pin: undefined })));
    renderPlaces();

    expect(await screen.findByLabelText('Places')).toHaveValue('30 places · as the source lists them');
    fireEvent.click(screen.getByRole('button', { name: 'Show places' }));
    expect(screen.getByText('showing 25 of 30 places')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Part 30' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show all 30 places' }));
    expect(screen.getByRole('button', { name: 'Part 30' })).toBeInTheDocument();
    expect(screen.queryByText(/showing 25 of/)).toBeNull();
  });

  it('says what UNESCO gives where its longitude is counted from an old meridian', async () => {
    answer(place({ latitude: 38.3883, longitude: -3.3687, old_meridian: { meridian: 'Madrid', longitude: -0.3192 } }));
    renderPlaces();

    expect(await screen.findByText(
      /UNESCO gives 38\.3883, -0\.3192, counted from Madrid instead of Greenwich\. We converted it\. The one place/,
    )).toBeInTheDocument();
  });

  it("says the same on a site's row of such a part, and nothing on the others", async () => {
    answer(
      place({ id: 1, name: 'Poyo Inf. de la Cimbarra', latitude: 38.3883, longitude: -3.3687, old_meridian: { meridian: 'Madrid', longitude: -0.3192 } }),
      place({ id: 2, name: 'Poyo medio Cimbarra', latitude: 38.3891, longitude: -3.3761 }),
    );
    renderPlaces();
    fireEvent.click(await screen.findByRole('button', { name: 'Show places' }));
    expect(screen.getByText(/38\.3883, -3\.3687 · UNESCO gives longitude -0\.3192, counted from Madrid$/)).toBeInTheDocument();
    expect(screen.getByText(/38\.3891, -3\.3761$/)).toBeInTheDocument();
  });

  it('says an unread place is one readers are not sent to yet, and hands the reason to the form', async () => {
    answer(place({ unread: true }));
    renderPlaces();

    expect(await screen.findByText(/Unread: readers are sent here once it is published/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Move or rename British Museum' }));
    // Publishing, not the withdrawn card's "false alarm", is what would show it.
    expect(screen.getByText('unseen=unread')).toBeInTheDocument();
  });

  it('says a turned-down place is turned down, not unread, and hands that reason to the form', async () => {
    // A refused place is also unread (ADR-0053), so reading `unread` alone would
    // call it unread and offer publishing, which the publish refuses (#859).
    answer(place({ unread: true, refused: true }));
    renderPlaces();

    expect(await screen.findByText(/Turned down: readers are not sent here/)).toBeInTheDocument();
    expect(screen.queryByText(/Unread: readers are sent here once it is published/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Move or rename British Museum' }));
    expect(screen.getByText('unseen=refused')).toBeInTheDocument();
  });

  it('sends a turned-down place under a withdrawn object to the object’s own question', async () => {
    // This read hides a refused or unread object and deliberately not a withdrawn
    // one, so such a place is served here while the review page disables *Ask about
    // it again* on the same row. Without the object's fact the two screens said
    // opposite things about the same point.
    answer(place({ unread: true, refused: true }));
    renderPlaces(4, ['United Kingdom'], '2026-09-09T20:00:00Z');

    expect(await screen.findByText(/under an object with a question of its own/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Move or rename British Museum' }));
    expect(screen.getByText('unseen=blocked')).toBeInTheDocument();
  });

  it('says an object whose every place is gone has none readers can be sent to', async () => {
    // The read offers what readers can be sent to, so an object whose only place
    // the source withdrew answers with no rows — and "0 places" behind a disclosure
    // that opens onto nothing would be the wrong thing to say about it.
    answer();
    renderPlaces();

    expect(await screen.findByDisplayValue('No place readers can be sent to')).toBeInTheDocument();
    expect(screen.getByText(/The review page is where that is answered/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Move or rename/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show places' })).toBeNull();
  });

  it('says when the places could not be listed, rather than showing none', async () => {
    mockedLocations.mockRejectedValue(new Error('Experience not found'));
    renderPlaces();

    expect(await screen.findByText('Could not list its places: Experience not found')).toBeInTheDocument();
  });
});
