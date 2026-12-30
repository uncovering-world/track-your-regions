/**
 * A place's outline in the curate dialog (#2471, ADR-0354): what it is and
 * whose, and the three things a curator may say of it. It is replaced by an
 * OpenStreetMap object's or a Commons map file's, removed, or handed back to
 * the sources. Each is saved at once, never by Save Changes.
 *
 * A replacement is looked at first: the server reads the named object, and the
 * field draws it beside the place's pin with its name, its area and how far it
 * is, so an outline of another place is seen before it is kept. Drawing by hand
 * is not offered.
 *
 * One map at most, and only once asked for: each holds a WebGL context
 * (`PointPreviewDialog`).
 */

import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Box, Button, Link, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Marker } from 'react-map-gl/maplibre';
import { commonsDataPage } from '@tyr/shared/outlineCredits';
import type { ExperienceDetail } from '../../api/experiences';
import {
  handOutlineBack, previewOutline, removeOutline, replaceOutline, type OutlineAnswered, type OutlinePreview,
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

/** What the outline was read from, each object linked to its page. */
function ReadFrom({ outline }: { outline: NonNullable<OutlineDetail['outline']> }) {
  return (
    <>
      {outline.objects.map((object, index) => (
        <span key={object}>
          {index > 0 && ', '}
          <Link
            href={outline.origin === 'commons' ? commonsDataPage(object) : `https://www.openstreetmap.org/${object}`}
            target="_blank" rel="noopener noreferrer"
          >
            {object}
          </Link>
        </span>
      ))}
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
function doneWords(act: Act, { drawn }: OutlineAnswered): string {
  if (act.word === 'replace') return 'The new outline is saved.';
  if (act.word === 'remove') return 'The outline is removed.';
  return drawn ? 'The sources’ outline is back.' : 'The sources decide again, and none draws an outline now.';
}

export function OutlineField({ experienceId, detail, busy, onAnswered }: {
  experienceId: number;
  /** The place's own read; the field waits for it. */
  detail: OutlineDetail | undefined;
  /** An answer of the dialog is being saved, this field's own among them. */
  busy: boolean;
  /** After a change landed: the caller refreshes what shows the place. */
  onAnswered: () => void;
}) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const [naming, setNaming] = useState(false);
  const [shown, setShown] = useState(false);
  const title = useRef<HTMLParagraphElement>(null);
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
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.curationLogAll });
      onAnswered();
    },
  });
  const colour = detail ? experienceColor(detail.kind_id, detail.type) : '';
  const held = useMemo<PlaceOutline | null>(() => (detail?.boundary_geojson ? {
    id: detail.id, name: '', areaKm2: detail.area_km2, commons: commonsOf(detail.outline),
    feature: { type: 'Feature', geometry: detail.boundary_geojson, properties: { color: colour } },
  } : null), [detail, colour]);
  if (!detail) return null;
  const waiting = busy || act.isPending;
  const whose = whoseOutline(detail);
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
          <Typography variant="body2">Read from <ReadFrom outline={detail.outline} /></Typography>
          <Box sx={{ '& > *': { mb: '0 !important' } }}><ExtentLine areaKm2={held.areaKm2} commons={held.commons} /></Box>
        </>
      )}
      {whose && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{whose}</Typography>}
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
              <Button size="small" disabled={waiting} onClick={() => { act.reset(); setNaming(true); }}>
                {held ? 'Replace the outline' : 'Add an outline'}
              </Button>
            )}
            {held && <AnswerButton size="small" busy={waiting} onClick={() => act.mutate({ word: 'remove' })}>Remove the outline</AnswerButton>}
            {detail.outline_claimed && (
              <AnswerButton size="small" busy={waiting} onClick={() => act.mutate({ word: 'back' })}>Use the sources’ outline</AnswerButton>
            )}
          </Stack>
          <AnswerRefusal reason={act.isError ? act.error.message : null} />
        </>
      )}
      <Typography role="status" variant="body2" sx={{ mt: act.isSuccess ? 0.5 : 0 }}>
        {act.isSuccess && !naming ? doneWords(act.variables, act.data) : ''}
      </Typography>
    </Box>
  );
}
