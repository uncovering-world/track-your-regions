/**
 * A day a curator picks from a pop-up list (#2648, #2649): the source's day,
 * where it states one (Liverpool's removal from the List on 21 July 2021, the
 * Kakhovka Dam's end on 6 June 2023), another day typed in, or none known.
 * Another day is a year, its month and its day, each optional below the
 * year, and, where the place is older than the common era, the era: the
 * Colossus of Rhodes fell in 226 BC.
 *
 * The answer card holds the choice; this draws it and reads it as a day
 * (`chosenDay`), by the rule the server holds the answer to.
 */

import { Link, MenuItem, Stack, TextField } from '@mui/material';
import { isValidPlaceDate, latestDayOnEarth, periodOf } from '@tyr/shared/lifetime';
import { formatApproximateDate, monthNames } from '../../utils/dateFormat';

/** A day as an answer sends it: a year (negative before the common era), or its month, or its day. */
export interface PickedDay { year: number; month: number | null; day: number | null }

/** Which day the curator picked: the source's, another, or none known. */
export type DayPick = 'source' | 'other' | 'unknown';

/** Another day as typed, each field as the curator left it. */
export interface TypedDay { year: string; month: string; day: string; era: 'AD' | 'BC' }

export const NOTHING_TYPED: TypedDay = { year: '', month: '', day: '', era: 'AD' };

/** A held date as a form's typed fields, so *Change…* starts from it: its year, month and day, and its era. */
export const typedOf = (date: { year: number; month: number | null; day: number | null } | null): TypedDay => (date
  ? { year: String(Math.abs(date.year)), month: date.month ? String(date.month) : '', day: date.day ? String(date.day) : '', era: date.year < 0 ? 'BC' : 'AD' }
  : NOTHING_TYPED);

/**
 * The day the choice stands for: the source's, null where none is known, or
 * undefined while another day is not a day yet. A day exists and is not still
 * ahead (`isValidPlaceDate`): 31 February is not one. A work's date may
 * reach further back than a place's (`earliestYear`, `EARLIEST_MADE_YEAR`).
 */
export function chosenDay(
  pick: DayPick, offer: PickedDay | null, typed: TypedDay, earliestYear?: number,
): PickedDay | null | undefined {
  if (pick === 'source') return offer;
  if (pick === 'unknown') return null;
  const written = Number(typed.year);
  if (!Number.isInteger(written) || written < 1 || typed.year.trim() === '') return undefined;
  const year = typed.era === 'BC' ? -written : written;
  const month = typed.month === '' ? null : Number(typed.month);
  const day = month === null || typed.day.trim() === '' ? null : Number(typed.day);
  const date = { year, month, day, span: null, circa: false };
  const today = latestDayOnEarth(new Date());
  if (!isValidPlaceDate(date, today.year, earliestYear) || periodOf(date).first > periodOf({ ...today, span: null, circa: false }).first) return undefined;
  return { year, month, day };
}

/** A day as a reader reads it: "6 June 2023", "March 1966", "1966", "226 BC". */
export function dayWords(day: PickedDay): string {
  if (day.year < 0) return `${-day.year} BC`;
  return formatApproximateDate(day);
}

interface DayChoiceProps {
  /** What the pop-up list is labelled: "Removed on", "Gone since". */
  label: string;
  /** The source's day, where it states one. */
  offer: PickedDay | null;
  /**
   * How the offer reads where it is not a day: a work's made date stated to its
   * century reads "16th century", never the year that stands for it.
   */
  offerLabel?: string;
  /** The source's page, named under its day: "From Wikidata: Frick Madison". */
  source?: { href: string | null; name: string } | null;
  pick: DayPick;
  onPick: (pick: DayPick) => void;
  typed: TypedDay;
  onType: (typed: TypedDay) => void;
  /** Whether a year before the common era may be typed. */
  withEra?: boolean;
  /**
   * How the choice of no day reads: "Not known", or what no day means where it
   * is not a date not known, "No founding" (#3174); null where none is offered.
   */
  unknownLabel?: string | null;
  /**
   * Whether the pop-up list is drawn: false where the answer already chose
   * another day ("Another year…", #3133), whose fields stand alone.
   */
  listed?: boolean;
}

/** The pop-up list, and the fields of another day once it is picked. */
export function DayChoice({
  label, offer, offerLabel, source, pick, onPick, typed, onType, withEra = false, unknownLabel = 'Not known', listed = true,
}: DayChoiceProps) {
  return (
    <Stack spacing={1}>
      {listed && <TextField
        select
        size="small"
        label={label}
        value={pick}
        onChange={(e) => onPick(e.target.value as DayPick)}
        sx={{ maxWidth: 320 }}
        helperText={pick === 'source' && source?.href
          ? <Link href={source.href} target="_blank" rel="noopener noreferrer">From Wikidata: {source.name}</Link>
          : undefined}
      >
        {offer && <MenuItem value="source">{offerLabel ?? dayWords(offer)}</MenuItem>}
        <MenuItem value="other">Another date…</MenuItem>
        {unknownLabel !== null && <MenuItem value="unknown">{unknownLabel}</MenuItem>}
      </TextField>}
      {pick === 'other' && (
        // Wraps on a phone: year, era, month and day side by side are wider
        // than a dialog at 400 px, and squeezed they read "A…" and "D…".
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          <TextField
            size="small" label="Year" value={typed.year} sx={{ width: 100 }}
            inputProps={{ inputMode: 'numeric' }}
            onChange={(e) => onType({ ...typed, year: e.target.value })}
          />
          {withEra && (
            <TextField
              select size="small" label="Era" value={typed.era} sx={{ width: 90 }}
              onChange={(e) => onType({ ...typed, era: e.target.value as TypedDay['era'], month: '', day: '' })}
            >
              <MenuItem value="AD">AD</MenuItem>
              <MenuItem value="BC">BC</MenuItem>
            </TextField>
          )}
          <TextField
            select size="small" label="Month" value={typed.month} sx={{ width: 150 }} disabled={typed.era === 'BC'}
            onChange={(e) => onType({ ...typed, month: e.target.value, day: e.target.value === '' ? '' : typed.day })}
          >
            <MenuItem value="">Not known</MenuItem>
            {monthNames().map((name, index) => <MenuItem key={name} value={String(index + 1)}>{name}</MenuItem>)}
          </TextField>
          <TextField
            size="small" label="Day" value={typed.day} sx={{ width: 80 }} disabled={typed.month === ''}
            inputProps={{ inputMode: 'numeric' }}
            onChange={(e) => onType({ ...typed, day: e.target.value })}
          />
        </Stack>
      )}
    </Stack>
  );
}
