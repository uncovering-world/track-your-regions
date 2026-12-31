/**
 * Where the object is, as a field of the curate dialog — beside its name, where a
 * fact about the object belongs — with the way to correct it.
 *
 * The one door to a place for 1178 of 1671 objects — all 127 museums, all 265
 * monuments, 786 World Heritage sites (measured 2026-09-06). An object with one
 * place has no row for it anywhere: every places list on a card is drawn for
 * `isMultiLocation` only, and for a reader that is right, since the object row is
 * the place. A curator who opened the object to fix a pin on the wrong side of the
 * block had nothing to click. A serial site gets the same field, its parts folded
 * behind a count, so the object screen follows the rule #583 is built on: a place
 * is corrected wherever a curator is looking at one.
 *
 * A field and not a section, on the product review of 2026-09-06: the dialog is a
 * form, and "where it is" read as a form row after the name is the object's own
 * fact, where the same thing as a heading under Reject read as an afterthought.
 * Read-only, since the value is a map's to change, not a keyboard's.
 *
 * Reads `GET /api/experiences/:id/locations`, the object's own read of its
 * pins: the place itself, or its parts (ADR-0232 decision 3). For a curator in
 * scope it answers the unread parts as well (`maySeeUnreadExperience`,
 * ADR-0025): a gated arrival's places are part of what a curator is judging,
 * and the row says so, since correcting one shows readers nothing until it is
 * published. It answers *nothing* for an object whose every place the source
 * withdrew or a curator declared gone — the read offers what readers can be
 * sent to — and that is said as what it is rather than as a count of nothing.
 * Under a key `invalidateExperiences` names, so a correction saved in the dialog
 * refetches it.
 *
 * Capped the way the review page caps its lists: the largest serial nomination
 * holds 758 places, and a dialog is not a place to read 758 of anything. The cap
 * is said and lifted on request, never silent.
 */

import { useState } from 'react';
import {
  Alert, Box, Button, Chip, Collapse, IconButton, InputAdornment, TextField, Tooltip, Typography,
} from '@mui/material';
import PlaceIcon from '@mui/icons-material/Place';
import EditLocationAltIcon from '@mui/icons-material/EditLocationAlt';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { useQuery } from '@tanstack/react-query';
import { fetchExperienceLocations, type ExperienceLocationDetail } from '../../api/experiences';
import { locationLabel } from '../../utils/locationLabel';
import { claimLabel } from '../../utils/placeClaims';
import { ContentsList } from './ContentsList';
import { PointPreviewDialog } from './PointPreviewDialog';
import type { UnseenReason } from './PointCorrection';
import { queryKeys } from '../../api/queryKeys';

/** As many as the review page lists before it says "showing N of M". */
const PLACES_SHOWN = 25;

/**
 * Why readers do not see the place, where the read says they do not.
 *
 * The mark is asked first, because the state cannot tell the two apart: a part a
 * curator turned down stays unread (ADR-0053), and reading that alone called it
 * unread and offered publishing as the remedy — which the publish refuses (#859).
 */
function unseenReason(
  place: ExperienceLocationDetail, objectMissingSince?: string | null,
): UnseenReason | undefined {
  if (place.refused) return objectMissingSince ? 'blocked' : 'refused';
  return place.unread ? 'unread' : undefined;
}

/**
 * Who sees the place, in the words its own reason decides.
 *
 * Three states rather than two (#859): a turned-down place is not unread and
 * not shown either, and a boolean gives it the wrong sentence
 * on both branches — "readers are sent here once it is published" of a place
 * publishing refuses, and "the one place readers are sent to" of a place nobody
 * is sent to.
 */
const WHO_SEES_IT: Record<UnseenReason | 'seen', string> = {
  unread: 'Unread: readers are sent here once it is published.',
  withdrawn: 'Withdrawn: readers are not sent here, and only “false alarm” brings it back.',
  refused: 'Turned down: readers are not sent here, and publishing will not send them — '
    + 'ask about it again on the review page first.',
  // Unreachable on this screen — the object's read leaves a place the source
  // has dropped out — and stated anyway, because the table is what a fifth value would be
  // added to and a gap is how one arrives unnoticed.
  dropped: 'Turned down, and the source has stopped listing it: nothing will show it '
    + 'until the source lists it again.',
  blocked: 'Turned down, under an object with a question of its own: answer that first, '
    + 'then ask about this place again.',
  seen: 'The one place readers are sent to.',
};

/** The same three states as a chip, and nothing where readers do see the place. */
const UNSEEN_CHIP: Record<UnseenReason | 'seen', string | null> = {
  unread: 'unread',
  withdrawn: 'withdrawn',
  refused: 'turned down',
  dropped: 'turned down, dropped',
  blocked: 'turned down',
  seen: null,
};

function coordinate(place: ExperienceLocationDetail): string {
  return `${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}`;
}

/** What the source gives where it counts the longitude from an old meridian, so a curator knows whose number the pin follows. */
function sourceGives({ latitude, old_meridian: old }: ExperienceLocationDetail): string {
  if (!old) return '';
  return `UNESCO gives ${latitude.toFixed(4)}, ${old.longitude.toFixed(4)}, counted from ${old.meridian} instead of Greenwich. We converted it. `;
}

/** The pin icon every shape of the field opens with. */
const pinAdornment = (
  <InputAdornment position="start"><PlaceIcon fontSize="small" color="primary" /></InputAdornment>
);

export function CurationPlaces({
  experienceId, experienceName, regionId, regionNames, objectMissingSince, onShowOutline,
}: {
  experienceId: number;
  experienceName: string;
  /** The region whose batch draws the pins, where the dialog was opened from a region's map. */
  regionId: number | null;
  /**
   * The regions the object is placed in, for the one-place row's value line:
   * read from placement, never a stored country (ADR-0232 decision 5).
   */
  regionNames?: string[] | null;
  /**
   * Set where the source has stopped listing the *object*, which is a question of
   * its own and blocks the take-back under it (#859).
   *
   * The read this screen uses does not filter the object on it — it hides a refused
   * or unread object and deliberately not a withdrawn one — so a turned-down place
   * under such an object is served here while the review page disables *Ask about
   * it again* on the same row. Without this the two screens say opposite things.
   */
  objectMissingSince?: string | null;
  /** Leads to the outline's section; given only where the outline is what puts the place's marker where it stands (#3883). */
  onShowOutline?: () => void;
}) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.experience.locations(experienceId),
    queryFn: () => fetchExperienceLocations(experienceId),
  });
  // The place a curator opened, held as the place rather than a flag. The dialog
  // around this reconciles across objects and keys this field on the object, so
  // a place opened here never outlives the object it belongs to.
  const [open, setOpen] = useState<ExperienceLocationDetail | null>(null);
  // What the last correction did, said here: this screen has no other line for it.
  const [notice, setNotice] = useState<string | null>(null);

  if (isLoading) {
    return <TextField label="Location" size="small" fullWidth value="Loading…" slotProps={{ input: { readOnly: true } }} />;
  }
  if (isError || !data) {
    return (
      <Typography variant="body2" color="error">
        Could not list its places{error instanceof Error ? `: ${error.message}` : '.'}
      </Typography>
    );
  }

  const places = data.locations;
  if (places.length === 0) return <NoPlaceField />;

  const single = places.length === 1 ? places[0] : null;
  // The one place of a museum or a monument is the object: its row reads the
  // object's name, not its coordinate or a reference the source happened to give.
  // A serial site's parts keep the map's own labels, since telling them apart
  // is the point.
  const label = (place: ExperienceLocationDetail) =>
    (single && !place.name ? experienceName : locationLabel(place));

  return (
    <>
      {single
        ? (
          <SinglePlaceField
            place={single}
            label={label(single)}
            regionNames={regionNames}
            objectMissingSince={objectMissingSince}
            onOpen={setOpen}
          />
        )
        : (
          <PlacesListField
            places={places}
            label={label}
            objectMissingSince={objectMissingSince}
            onOpen={setOpen}
          />
        )}
      {notice && (
        <Alert severity="info" onClose={() => setNotice(null)}>{notice}</Alert>
      )}
      {open && (
        <PointPreviewDialog
          open
          onClose={() => setOpen(null)}
          name={label(open)}
          latitude={open.latitude}
          longitude={open.longitude}
          correction={{
            place: {
              placeId: open.id,
              experienceId,
              objectName: experienceName,
              name: open.name,
              latitude: open.latitude,
              longitude: open.longitude,
              unseen: unseenReason(open, objectMissingSince),
              regionId,
              // The picture and the line the form edits, a part's own row's,
              // which the correction writes (ADR-0156). Any other place holds
              // them in its own dialog (#2117), so the form offers none.
              ...(open.is_part
                ? { imageUrl: open.image_url, imageCredit: open.image_credit, description: open.description }
                : {}),
            },
            onDone: setNotice,
            ...(onShowOutline && open.id === experienceId ? { onShowOutline: () => { setOpen(null); onShowOutline(); } } : {}),
          }}
        />
      )}
    </>
  );
}

/**
 * An object with no place readers can be sent to: its only place the source
 * withdrew, or a curator declared gone. Said as that, with where to answer for
 * it, rather than as "0 places" behind a disclosure that opens onto nothing.
 */
function NoPlaceField() {
  return (
    <TextField
      label="Location"
      size="small"
      fullWidth
      value="No place readers can be sent to"
      helperText="Its place was withdrawn by the source or declared gone. The review page is where that is answered; a place that comes back can be corrected here."
      slotProps={{ input: { readOnly: true, startAdornment: pinAdornment } }}
    />
  );
}

/** The one place of a museum or a monument, as a field: where it is, and the way in. */
function SinglePlaceField({ place, label, regionNames, objectMissingSince, onOpen }: {
  place: ExperienceLocationDetail;
  label: string;
  regionNames?: string[] | null;
  /** The object's own withdrawal, which blocks the take-back under it — see `unseenReason`. */
  objectMissingSince?: string | null;
  onOpen: (place: ExperienceLocationDetail) => void;
}) {
  const claim = claimLabel(place.curated_fields);
  const where = regionNames && regionNames.length > 0 ? ` · ${regionNames.join(', ')}` : '';
  const unseen = unseenReason(place, objectMissingSince);
  return (
    <TextField
      label="Location"
      size="small"
      fullWidth
      value={`${coordinate(place)}${where}`}
      helperText={`${sourceGives(place)}${WHO_SEES_IT[unseen ?? 'seen']} Open it to see the pin, or to move or rename it.`}
      slotProps={{
        input: {
          readOnly: true,
          startAdornment: pinAdornment,
          // The whole field opens the map, as its hint says. The icon in it is the keyboard's way in.
          onClick: () => onOpen(place),
          sx: { cursor: 'pointer', '& input': { cursor: 'pointer' } },
          endAdornment: (
            <InputAdornment position="end">
              {unseen && (
                <Chip label={UNSEEN_CHIP[unseen]} size="small" variant="outlined" sx={{ mr: 0.5 }} />
              )}
              {claim && <Chip label={claim} size="small" color="primary" variant="outlined" sx={{ mr: 0.5 }} />}
              <Tooltip title="Move or rename">
                <IconButton size="small" aria-label={`Move or rename ${label}`} onClick={(event) => { event.stopPropagation(); onOpen(place); }}>
                  <EditLocationAltIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}

/** A serial site's parts, folded behind a count and listed on request, capped and saying so. */
function PlacesListField({ places, label, objectMissingSince, onOpen }: {
  places: ExperienceLocationDetail[];
  label: (place: ExperienceLocationDetail) => string;
  /** The object's own withdrawal, which blocks the take-back under it — see `unseenReason`. */
  objectMissingSince?: string | null;
  onOpen: (place: ExperienceLocationDetail) => void;
}) {
  const [listOpen, setListOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? places : places.slice(0, PLACES_SHOWN);
  return (
    <>
      <TextField
        label="Places"
        size="small"
        fullWidth
        value={`${places.length} places · as the source lists them`}
        slotProps={{
          input: {
            readOnly: true,
            startAdornment: pinAdornment,
            endAdornment: (
              <InputAdornment position="end">
                <Button
                  size="small"
                  onClick={() => setListOpen(v => !v)}
                  endIcon={listOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                  sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
                >
                  {listOpen ? 'Hide places' : 'Show places'}
                </Button>
              </InputAdornment>
            ),
          },
        }}
      />
      <Collapse in={listOpen} unmountOnExit>
        <Box sx={{ px: 1 }}>
          <ContentsList
            noun="place"
            total={places.length}
            shown={shown.length}
            items={shown.map(place => ({
              id: place.id,
              primary: label(place),
              secondary: [
                coordinate(place),
                place.old_meridian && `UNESCO gives longitude ${place.old_meridian.longitude.toFixed(4)}, counted from ${place.old_meridian.meridian}`,
                UNSEEN_CHIP[unseenReason(place, objectMissingSince) ?? 'seen'] ?? null,
                claimLabel(place.curated_fields),
              ].filter(Boolean).join(' · '),
              onOpen: () => onOpen(place),
            }))}
          />
          {!showAll && places.length > PLACES_SHOWN && (
            <Button size="small" onClick={() => setShowAll(true)} sx={{ textTransform: 'none', mt: 0.5 }}>
              Show all {places.length} places
            </Button>
          )}
        </Box>
      </Collapse>
    </>
  );
}
