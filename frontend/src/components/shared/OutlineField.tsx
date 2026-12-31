/**
 * A place's outline in the curate dialog (#2471, ADR-0354): what it is and
 * whose, and the three things a curator may say of it. It is replaced by an
 * OpenStreetMap object's or a Commons map file's, removed, or handed back to
 * the sources. Each is saved at once, never by Save Changes, and the field says so.
 *
 * A press on *Remove the outline* asks how far the place's marker would move
 * (#3883), which the server finds by making the removal and keeping nothing. One
 * that moves the marker is confirmed under that distance; any other is made at once.
 *
 * A replacement is looked at first: the server reads the named object, and the
 * field draws it beside the place's pin with its name, its area and how far it
 * is, so an outline of another place is seen before it is kept. Drawing by hand
 * is not offered.
 *
 * One map at most, and only once asked for: each holds a WebGL context
 * (`PointPreviewDialog`).
 */

import { useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Box, Button, Link, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Marker } from 'react-map-gl/maplibre';
import { commonsDataPage } from '@tyr/shared/outlineCredits';
import type { ExperienceDetail } from '../../api/experiences';
import {
  foretellRemoval, handOutlineBack, lookAtOutline, previewOutline, removeOutline, replaceOutline,
  type OutlineAnswered, type OutlinePreview, type OutlineRemoval,
} from '../../api/outline';
import { queryKeys } from '../../api/queryKeys';
import { BASEMAP_ATTRIBUTION_CONTROL } from '../../constants/mapStyles';
import { BASEMAP_NAMING_BUILDINGS } from '../../utils/basemap';
import { experienceColor } from '../../utils/kindColors';
import type { MapLike } from '../../utils/mapUtils';
import { distanceLabel } from '../../utils/moveDescription';
import { AnswerButton, AnswerRefusal } from './AnswerButton';
import { ExtentLine, extentLabel } from './ExtentLine';
import { GuardedMap } from './GuardedMap';
import { OutlineCredit, commonsOf } from './OutlineCredit';
import { OutlineLayers, useFrameWithOutlines, type PlaceOutline } from './PointPreviewOutlines';

type OutlineDetail = Pick<
  ExperienceDetail,
  'id' | 'kind_id' | 'type' | 'shape' | 'pin' | 'boundary_geojson' | 'area_km2' | 'outline' | 'outline_claimed'
>;

/** A move under this many metres is none a person would see. */
const SEEN_MOVE_M = 1;
/** As many of a large site's objects as are named before the rest are asked for. */
const OBJECTS_SHOWN = 3;

/** What the server says of the outline a place shows; nothing, not even an earlier answer, where it shows none. */
export function useOutlineStanding(experienceId: number | undefined, drawn: boolean) {
  const { data } = useQuery({
    queryKey: queryKeys.experience.outline(experienceId),
    queryFn: () => lookAtOutline(experienceId!),
    enabled: experienceId !== undefined && drawn,
    staleTime: 60_000,
  });
  return drawn ? data : undefined;
}

/** What a removal does to the marker, said before it is made. */
function removalWords(removal: OutlineRemoval): string {
  if (removal.refusal !== null) return removal.refusal;
  if (removal.movesMetres === null) return 'Without the outline the place has no marker of its own: the map shows its parts instead.';
  return `Without the outline the marker moves about ${distanceLabel(removal.movesMetres)}, to the place’s own coordinates.`;
}

/** What stands between a press on *Remove* and a removal that moves the marker: how far, and the two answers. */
function BeforeRemoval({ told, failed, busy, onRemove, onKeep }: Readonly<{
  told: OutlineRemoval | null; failed: boolean; busy: boolean; onRemove: () => void; onKeep: () => void;
}>) {
  return (
    <>
      <Box role="status">
        {told && <Typography variant="body2" sx={{ mt: 0.5 }}>{removalWords(told)}</Typography>}
      </Box>
      {told?.refusal === null && (
        <Stack direction="row" spacing={1} sx={{ mt: 0.5 }}>
          <AnswerButton size="small" variant="contained" busy={busy} onClick={onRemove}>{told.movesMetres === null ? 'Remove the outline anyway' : 'Remove and move the marker'}</AnswerButton>
          <Button size="small" disabled={busy} onClick={onKeep}>Keep the outline</Button>
        </Stack>
      )}
      <AnswerRefusal reason={failed ? 'How far the marker would move could not be found, so nothing was removed. Try again in a moment.' : null} />
    </>
  );
}

/** Whether a removal is made at the press: one that moves nothing has nothing to say first. */
const movesNothing = (removal: OutlineRemoval) => removal.movesMetres !== null && removal.movesMetres < SEEN_MOVE_M;

const FRAME = { padding: 40, maxZoom: 17 };

/** Why the outline is as it is, or null where a source simply draws it, which its credit says. */
export function whoseOutline(detail: Pick<OutlineDetail, 'boundary_geojson' | 'outline_claimed' | 'shape'>): string | null {
  const drawn = detail.boundary_geojson !== null;
  if (detail.outline_claimed) {
    return drawn ? 'A curator chose it, so no run changes it.' : 'A curator removed it, so no run draws one here.';
  }
  if (drawn) return null;
  return detail.shape === 'none' ? 'Its parts are drawn instead. To correct a part’s outline, open that part and press Curate.' : 'No source draws one.';
}

/** Where the outline named stands to the pin, as the end of a sentence. */
function fromThePin(distanceKm: number | null): string {
  if (distanceKm === null) return '';
  return distanceKm === 0 ? ' It holds the place’s pin.' : ` It is ${distanceLabel(distanceKm * 1000)} from the place’s pin.`;
}

/** One outline beside the place's pin, framed together. */
function OutlineMap({ outline, pin }: { outline: PlaceOutline; pin: OutlineDetail['pin'] }) {
  const [map, setMap] = useState<MapLike | null>(null);
  const outlines = useMemo(() => [outline], [outline]);
  const [longitude, latitude] = pin ?? [0, 0];
  useFrameWithOutlines(map, outlines, pin ? [{ latitude, longitude }] : [], FRAME);
  return (
    <Box sx={{ height: 260, mt: 1 }}>
      <GuardedMap
        initialViewState={{ latitude, longitude, zoom: pin ? 11 : 1 }}
        mapStyle={BASEMAP_NAMING_BUILDINGS}
        attributionControl={BASEMAP_ATTRIBUTION_CONTROL}
        style={{ width: '100%', height: '100%' }}
        unavailableCompact
        unavailableDetail="Its area and its distance are below."
        onLoad={event => setMap(event.target)}
      >
        <OutlineLayers outlines={outlines} />
        {pin && <Marker latitude={latitude} longitude={longitude} />}
      </GuardedMap>
    </Box>
  );
}

/** What the outline was read from: each object by what it is called, and its id linked to its page. */
function ReadFrom({ outline, called }: { outline: NonNullable<OutlineDetail['outline']>; called: ReadonlyMap<string, string | null> }) {
  const [all, setAll] = useState(false);
  const shown = all ? outline.objects : outline.objects.slice(0, OBJECTS_SHOWN);
  const more = outline.objects.length - shown.length;
  return (
    <>
      {shown.map((object, index) => (
        <span key={object}>
          {index > 0 && '; '}
          {called.get(object) && <><bdi>{called.get(object)}</bdi>{', '}</>}
          <Link
            href={outline.origin === 'commons' ? commonsDataPage(object) : `https://www.openstreetmap.org/${object}`}
            target="_blank" rel="noopener noreferrer"
          >
            {object}
          </Link>
        </span>
      ))}
      {more > 0 && <>{' '}<Button size="small" onClick={() => setAll(true)}>Show {more} more</Button></>}
    </>
  );
}

/** Naming the object, and the look at what it draws before it is kept. */
function NameAnObject({ experienceId, colour, busy, refusal, onSave, onCancel }: {
  experienceId: number;
  colour: string;
  busy: boolean;
  /** Why the save was refused. */
  refusal: string | null;
  onSave: (object: string) => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState('');
  const look = useMutation({ mutationFn: (object: string) => previewOutline(experienceId, object) });
  const seen: OutlinePreview | undefined = look.data;
  const ask = () => { if (typed.trim() !== '' && !look.isPending) look.mutate(typed.trim()); };
  const drawn = useMemo<PlaceOutline | null>(() => (seen ? {
    id: experienceId, name: seen.name ?? seen.object, areaKm2: seen.areaKm2,
    commons: seen.licence ? { file: seen.object, licence: seen.licence } : null,
    feature: { type: 'Feature', geometry: seen.geometry, properties: { color: colour } },
  } : null), [seen, experienceId, colour]);
  return (
    <Box sx={{ mt: 1 }}>
      <Stack direction="row" spacing={1} alignItems="flex-start">
        <TextField
          label="OpenStreetMap object or Commons map file" size="small" fullWidth autoFocus
          value={typed} disabled={busy}
          // What was looked at is no longer what is typed.
          onChange={(event) => { setTyped(event.target.value); look.reset(); }}
          onKeyDown={(event: KeyboardEvent) => { if (event.key === 'Enter') { event.preventDefault(); ask(); } }}
          helperText="Its page’s address or its id, such as way/1155256213 or Data:Ayutthaya.map"
          slotProps={{ htmlInput: { maxLength: 500, autoComplete: 'off', spellCheck: false } }}
        />
        <AnswerButton variant="outlined" busy={look.isPending} disabled={typed.trim() === '' || busy} onClick={ask} sx={{ flexShrink: 0, height: 40 }}>
          Show it
        </AnswerButton>
      </Stack>
      <Box role="status">
        {seen && drawn && (
          <>
            <OutlineMap outline={drawn} pin={seen.pin} />
            <Typography variant="body2" sx={{ mt: 1 }}>
              <strong dir="auto">{drawn.name}</strong>{` covers ${extentLabel(seen.areaKm2)}.${fromThePin(seen.distanceKm)}`}
            </Typography>
            <Typography variant="caption" color="text.secondary"><OutlineCredit commons={drawn.commons} /></Typography>
          </>
        )}
      </Box>
      <AnswerRefusal reason={look.isError ? (look.error as Error).message : refusal} />
      <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
        {seen && <AnswerButton size="small" variant="contained" busy={busy} onClick={() => onSave(seen.object)}>Use this outline</AnswerButton>}
        <Button size="small" disabled={busy} onClick={onCancel}>Cancel</Button>
      </Stack>
    </Box>
  );
}

type Act = { word: 'replace'; object: string } | { word: 'remove' } | { word: 'back' };

/** What an act did, said once under the field. */
function doneWords(act: Act, { drawn, movedMetres }: OutlineAnswered): string {
  const moved = movedMetres !== null && movedMetres >= SEEN_MOVE_M ? ` The marker moved about ${distanceLabel(movedMetres)}.` : '';
  if (act.word === 'replace') return `The new outline is saved.${moved}`;
  if (act.word === 'remove') return `The outline is removed.${moved}`;
  return `${drawn ? 'The sources’ outline is back.' : 'The sources decide again, and none draws an outline now.'}${moved}`;
}

/** A removal's distance, asked at the press. One that moves nothing goes on to `remove`; any other is left to confirm. */
function useForetold(experienceId: number, remove: () => void) {
  const removal = useMutation({
    mutationFn: () => foretellRemoval(experienceId),
    onSuccess: (told) => { if (movesNothing(told)) remove(); },
  });
  return { ...removal, toConfirm: removal.data && !movesNothing(removal.data) ? removal.data : null };
}

/** The line that says whose answer the outline is, and the one that says how it is saved. */
function OutlineNotes({ detail, holdsMarker }: Readonly<{ detail: OutlineDetail; holdsMarker: boolean }>) {
  const whose = whoseOutline(detail);
  return (
    <>
      {whose && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{whose}</Typography>}
      {holdsMarker && <Typography variant="body2" sx={{ mt: 0.5 }}>The marker stands where it does because of this outline.</Typography>}
      {detail.shape !== 'none' && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          A change to the outline is saved at once, without Save Changes.
        </Typography>
      )}
    </>
  );
}

/** What the last act did. It stays mounted while empty, so a screen reader hears the words arrive. */
function DoneLine({ words }: Readonly<{ words: string }>) {
  return <Typography role="status" variant="body2" sx={{ mt: words ? 0.5 : 0 }}>{words}</Typography>;
}

export function OutlineField({ experienceId, detail, busy, onAnswered, onMoved, titleRef }: {
  experienceId: number;
  /** The place's own read; the field waits for it. */
  detail: OutlineDetail | undefined;
  /** An answer of the dialog is being saved, this field's own among them. */
  busy: boolean;
  /** After a change landed: the caller refreshes what shows the place. */
  onAnswered: () => void;
  /** After a change that moved the marker, for a surface whose map shows it. */
  onMoved?: () => void;
  /** The section's title, where another field leads a curator to it. */
  titleRef?: RefObject<HTMLParagraphElement | null>;
}) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const [naming, setNaming] = useState(false);
  const [shown, setShown] = useState(false);
  const ownTitle = useRef<HTMLParagraphElement>(null);
  const title = titleRef ?? ownTitle;
  const standing = useOutlineStanding(experienceId, detail?.boundary_geojson != null);
  const called = useMemo(() => new Map(standing?.objects.map(one => [one.object, one.called])), [standing]);
  const act = useMutation({
    mutationKey: queryKeys.experience.outlineWrite,
    mutationFn: (said: Act) => {
      if (said.word === 'replace') return replaceOutline(experienceId, said.object);
      return said.word === 'remove' ? removeOutline(experienceId) : handOutlineBack(experienceId);
    },
    onSuccess: () => {
      setNaming(false);
      // The pressed button may be gone once the place is read again, and the focus with it.
      title.current?.focus();
    },
    // A refusal says the card moved on, so what it shows is read again too.
    onSettled: (answered) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.curationLogAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.outline(experienceId) });
      onAnswered();
      if ((answered?.movedMetres ?? 0) >= SEEN_MOVE_M) onMoved?.();
    },
  });
  const removal = useForetold(experienceId, () => act.mutate({ word: 'remove' }));
  const colour = detail ? experienceColor(detail.kind_id, detail.type) : '';
  const held = useMemo<PlaceOutline | null>(() => (detail?.boundary_geojson ? {
    id: detail.id, name: '', areaKm2: detail.area_km2, commons: commonsOf(detail.outline),
    feature: { type: 'Feature', geometry: detail.boundary_geojson, properties: { color: colour } },
  } : null), [detail, colour]);
  if (!detail) return null;
  const waiting = busy || act.isPending || removal.isPending;
  const close = () => {
    act.reset();
    setNaming(false);
    title.current?.focus();
  };
  return (
    <Box role="group" aria-labelledby={titleId}>
      <Typography id={titleId} ref={title} tabIndex={-1} variant="subtitle2" component="p" sx={{ outline: 'none' }}>Outline</Typography>
      {held && detail.outline && (
        <>
          <Typography variant="body2">Read from <ReadFrom outline={detail.outline} called={called} /></Typography>
          <Box sx={{ '& > *': { mb: '0 !important' } }}><ExtentLine areaKm2={held.areaKm2} commons={held.commons} /></Box>
        </>
      )}
      <OutlineNotes detail={detail} holdsMarker={standing?.holdsMarker === true} />
      {held && shown && !naming && <OutlineMap outline={held} pin={detail.pin} />}
      {naming ? (
        <NameAnObject
          experienceId={experienceId} colour={colour} busy={waiting} refusal={act.isError ? act.error.message : null}
          onSave={object => act.mutate({ word: 'replace', object })} onCancel={close}
        />
      ) : (
        <>
          <Stack direction="row" spacing={1} sx={{ mt: 0.5 }} flexWrap="wrap" useFlexGap>
            {held && (
              <Button size="small" aria-expanded={shown} onClick={() => setShown(!shown)}>
                {shown ? 'Hide the map' : 'Show it on the map'}
              </Button>
            )}
            {detail.shape !== 'none' && (
              <Button size="small" disabled={waiting} onClick={() => { act.reset(); removal.reset(); setNaming(true); }}>
                {held ? 'Replace the outline' : 'Add an outline'}
              </Button>
            )}
            {held && <AnswerButton size="small" busy={waiting} onClick={() => { act.reset(); removal.mutate(); }}>Remove the outline</AnswerButton>}
            {detail.outline_claimed && (
              <AnswerButton size="small" busy={waiting} onClick={() => { removal.reset(); act.mutate({ word: 'back' }); }}>Use the sources’ outline</AnswerButton>
            )}
          </Stack>
          <BeforeRemoval told={act.isSuccess ? null : removal.toConfirm} failed={removal.isError} busy={waiting}
            onRemove={() => act.mutate({ word: 'remove' })} onKeep={() => { removal.reset(); title.current?.focus(); }} />
          <AnswerRefusal reason={act.isError ? act.error.message : null} />
        </>
      )}
      <DoneLine words={act.isSuccess && !naming ? doneWords(act.variables, act.data) : ''} />
    </Box>
  );
}
