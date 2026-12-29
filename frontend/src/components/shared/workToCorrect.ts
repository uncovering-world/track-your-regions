/**
 * The work a curator opens for correction, apart from the form that corrects
 * it: the surfaces that open one are part of the visitor's bundle, and the
 * form (`WorkCorrection`) is loaded only when a curator opens a work
 * (`LazyWorkPreviewDialog`).
 */

import type { ExperienceTreasure, ImageCredit, MadeDate, WorkVenue } from '../../api/experiences';

/** The work a curator is correcting, as the surface that opened it knows it. */
export interface WorkToCorrect {
  treasureId: number;
  /** The museum the curator came from: what proves the work is theirs to correct. */
  experienceId: number;
  museumName: string;
  name: string;
  artists: string[];
  /** Those of them held by attribution alone (ADR-0320). */
  attributedArtists: string[];
  /** Whether anyone has vouched for the stored order yet (`'artists' = ANY(curated_fields)`). */
  artistsCurated: boolean;
  /** When it was made, as precisely as it is stored: 1503, the 16th century, about 100 BC. */
  made: MadeDate | null;
  imageUrl: string | null;
  imageCredit?: ImageCredit | null;
  /** On a print or a cast that several museums hold (#1733): this museum's own copy, with its picture or none. The picture above is then the one they share. */
  ownCopy?: { museum: string; imageUrl: string | null; imageCredit: ImageCredit | null };
  /** How many museums hang it, so the form can say how far the correction reaches. */
  venueCount?: number | null;
  /** Those museums, named, where the read that opened the form carries them (`WorkReach`). */
  venues?: WorkVenue[] | null;
  /** What it is — "painting", "woodblock print" — and the source's own id, for the dialog's header. */
  treasureType?: string | null;
  externalId?: string | null;
  /** The article its works run chose, in its own language, for the dialog's header (#2717); none links nothing. */
  wikipediaUrl?: string | null;
  /** The region whose batch drew the museum's pin, where the caller is on a region's map. */
  regionId?: number | null;
}

/**
 * A row of a museum's contents, as the dialog needs it.
 */
export function workToCorrect(
  museum: { id: number; name: string },
  work: ExperienceTreasure,
  regionId?: number | null,
): WorkToCorrect {
  return {
    treasureId: work.id,
    experienceId: museum.id,
    museumName: museum.name,
    name: work.name,
    artists: work.artists,
    attributedArtists: work.attributed_artists,
    artistsCurated: work.artists_curated,
    made: work.made,
    imageUrl: work.shared_picture ? work.shared_picture.image_url : work.image_url,
    imageCredit: work.shared_picture ? work.shared_picture.image_credit : work.image_credit,
    ownCopy: work.shared_picture && {
      museum: museum.name,
      imageUrl: work.pictured_copy === 'own' ? work.image_url : null,
      imageCredit: work.pictured_copy === 'own' ? work.image_credit ?? null : null,
    },
    venueCount: work.venue_count,
    venues: work.venues,
    treasureType: work.treasure_type,
    externalId: work.external_id,
    wikipediaUrl: work.wikipedia_url,
    regionId,
  };
}
