/**
 * What a place is on the map, as a curator sets it (ADR-0218 decision 3,
 * #2652): a pop-up list of the four shapes, each with one line of what it means
 * on the map, and under it what set the shape now.
 *
 * The kind's rule sets the shape first: a square is an area, a street and a
 * long bridge a line, a building a point. A place holding an outline of its
 * own of a hectare or more is an area (ADR-0239). A curator's choice replaces it, and
 * no run moves it back. A World Heritage site with components is always shown
 * by its parts, and a work cast more than once by its casts (ADR-0232 decision
 * 4), so for them the list is fixed and says why. "Shown by its parts"
 * may be chosen before any part arrives: the Egyptian pyramids lose the pin
 * that stood at an arbitrary point in Cairo. An area with no outline of its own
 * keeps its pin until one arrives, and the field says so under the list.
 */

import { useId } from 'react';
import { FormControl, InputLabel, ListItemText, MenuItem, Select, Typography } from '@mui/material';
import type { ExperienceDetail } from '../../api/experiences';
import { typeLabelFor } from '../../utils/experienceTypes';

/** A shape, as `experiences.shape` holds it. */
export type PlaceShape = ExperienceDetail['shape'];

/** Each shape, its name in the list and what it means on the map, in the list's order. */
export const SHAPE_CHOICES: ReadonlyArray<{ value: PlaceShape; label: string; help: string }> = [
  { value: 'point', label: 'A point', help: 'One pin, at any zoom.' },
  { value: 'area', label: 'An area', help: 'Its outline when close, a pin further out.' },
  { value: 'line', label: 'A line', help: 'Its line when close, a pin further out.' },
  { value: 'none', label: 'Shown by its parts', help: 'No pin of its own. Its parts are drawn, nothing until one is.' },
];

/** The shape as a sentence reads it: "an area", "shown by its parts". */
function shapeWords(shape: PlaceShape): string {
  const label = SHAPE_CHOICES.find(choice => choice.value === shape)?.label ?? shape;
  return label.charAt(0).toLowerCase() + label.slice(1);
}

/** A World Heritage site's types are adjectives ("cultural"), so its rule is named without one. */
const WORLD_HERITAGE_KIND_ID = 1;

/** "a square", "an aqueduct". */
function withArticle(word: string): string {
  return `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`;
}

/** A kind the place is in, with its type there. */
export interface KindType { kind_id: number; type: string | null }

/**
 * What set the shape now, as the line under the list says it. The rule reads
 * the type a place has in one of its kinds, so the line names the first type
 * that is a noun: Meidan Emam is a cultural World Heritage site and a square,
 * and it is an area because it is a square.
 */
export function shapeNowLine(shape: PlaceShape, by: ExperienceDetail['shape_by'], kinds: ReadonlyArray<KindType>): string {
  const now = `Now: ${shapeWords(shape)}`;
  if (by === 'components') return 'A World Heritage site with components is always shown by its parts.';
  if (by === 'casts') return 'A work cast more than once is always shown by its casts.';
  if (by === 'curator') return `${now}, chosen by a curator. Your choice will replace it.`;
  if (by === 'parts') return `${now}, by where its parts lie. Your choice will replace it.`;
  if (by === 'line') return `${now}, since it holds a line of its own beside its parts. Your choice will replace it.`;
  if (by === 'outline') return `${now}, since its outline covers a hectare or more. Your choice will replace it.`;
  const typed = kinds.find(kind => kind.type && kind.kind_id !== WORLD_HERITAGE_KIND_ID);
  const what = typed?.type ? ` for ${withArticle(typeLabelFor(typed.kind_id, typed.type).toLowerCase())}` : '';
  return `${now}, by the kind's rule${what}. Your choice will replace it.`;
}

/** What a chosen area or line shows while the place holds no outline or line of its own. */
export function stillAPinLine(chosen: PlaceShape | '', holds: { outline: boolean; line: boolean }): string | null {
  if (chosen === 'area' && !holds.outline) return 'It holds no outline yet, so it stays a pin until one arrives.';
  if (chosen === 'line' && !holds.line) return 'It holds no line yet, so it stays a pin until one arrives.';
  return null;
}

export function PlaceShapeField({ value, onChange, detail, kinds, disabled }: {
  /** The shape the form holds; empty until the place's own read arrives. */
  value: PlaceShape | '';
  onChange: (shape: PlaceShape) => void;
  /** The place's own read, which says what set the shape and what the place holds. */
  detail: Pick<ExperienceDetail, 'shape' | 'shape_by' | 'boundary_geojson' | 'holds_line'> | undefined;
  /** The kinds the place is in and its type in each, which the kinds' rule reads. */
  kinds: ReadonlyArray<KindType>;
  disabled?: boolean;
}) {
  const labelId = useId();
  const lineId = useId();
  const fixed = detail?.shape_by === 'components' || detail?.shape_by === 'casts';
  const now = detail ? shapeNowLine(detail.shape, detail.shape_by, kinds) : null;
  const stillAPin = detail
    ? stillAPinLine(value, { outline: detail.boundary_geojson != null, line: detail.holds_line })
    : null;

  return (
    <FormControl fullWidth size="small" disabled={disabled || !detail || fixed}>
      <InputLabel id={labelId}>On the map</InputLabel>
      <Select
        labelId={labelId}
        label="On the map"
        value={value}
        onChange={e => onChange(e.target.value as PlaceShape)}
        SelectDisplayProps={{ 'aria-describedby': now ? lineId : undefined }}
        // The closed field names the shape alone; the open list says what each means.
        renderValue={selected => SHAPE_CHOICES.find(choice => choice.value === selected)?.label ?? ''}
      >
        {SHAPE_CHOICES.map(choice => (
          // Wrapped on a phone, where the longest help line is wider than the list.
          <MenuItem key={choice.value} value={choice.value} sx={{ py: 0.75, whiteSpace: 'normal' }}>
            <ListItemText
              primary={choice.label}
              secondary={choice.help}
              slotProps={{ primary: { sx: { fontWeight: 600 } } }}
              sx={{ my: 0 }}
            />
          </MenuItem>
        ))}
      </Select>
      {now && (
        <Typography id={lineId} variant="caption" color="text.secondary" sx={{ mt: 0.75, display: 'block' }}>
          {now}
        </Typography>
      )}
      {stillAPin && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          {stillAPin}
        </Typography>
      )}
    </FormControl>
  );
}
