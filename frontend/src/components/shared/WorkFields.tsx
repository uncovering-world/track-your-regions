/**
 * The fields of a work a curator writes, shared by the form that corrects one
 * the catalogue holds (`WorkCorrection`) and the one that adds one (`AddWork`,
 * #3741). A field sent is a field claimed, so only what was changed is.
 */

import { useState } from 'react';
import { Button, Chip, Stack, TextField, Typography } from '@mui/material';
import { copyWord } from '../../utils/copyWord';
import { creatorsBrief } from '../../utils/creatorList';
import { tidyLabel } from '@tyr/shared/labels';
import { MakerList, MAX_MAKERS } from './MakerList';
import { chosenDay, DayChoice, NOTHING_TYPED, type DayPick, type PickedDay, type TypedDay } from './DayChoice';
import { madeWords } from './periodWords';
import { correctedMade, EARLIEST_MADE_YEAR, type GivenDay, type GivenMade } from '@tyr/shared/lifetime';
import { PictureWithCredit } from './PictureWithCredit';
import { extractImageUrl, toThumbnailUrl } from '../../utils/imageUrl';
import type { ImageCredit, MadeDate } from '../../api/experiences';
import type { WorkToCorrect } from './workToCorrect';

/** What the fields start from. */
export type EditedWork = Pick<WorkToCorrect, 'name' | 'artists' | 'attributedArtists' | 'artistsCurated' | 'made' | 'imageUrl' | 'imageCredit' | 'ownCopy' | 'treasureType'>;

export type Correction = { name?: string; artists?: string[]; attributedArtists?: string[]; made?: GivenMade | null; imageUrl?: string; copyImageUrl?: string };

/**
 * Whether two maker lists are the same names in the same order.
 *
 * Order-sensitive on purpose, and that is the whole point of the field: the same
 * people in another order is precisely the change a curator makes here, so the
 * set comparison the importer uses (`sameLabelSet`) would report nothing.
 */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, i) => name === b[i]);
}

/** Whether two lists hold the same names, in whatever order: which makers are in doubt has none. */
export const sameNames = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(name => b.includes(name));

/**
 * **Everything the endpoint would refuse, refused here in words.**
 *
 * A Zod failure reaches the client as `{ error: 'Validation error' }` with the
 * reason in `details` as Zod's own words about a body path (`imageUrl: Invalid
 * input`), so anything this form lets through and the server then turns down
 * comes back as a red box a curator cannot act on. Each is a value a curator
 * can plausibly type; a made date is held to the server's rule by the date
 * field itself (`chosenDay`), which reads nothing it would refuse.
 *
 * Its own function, and exported for its test, because these are claims about
 * what the *server* accepts: they are worth pinning where they can be read
 * against `editWorkBodySchema` rather than driven through a form.
 */
export function refusals(name: string, picture: string, makers: string[] = []) {
  // A title cleared to nothing. The endpoint's `min(1)` is the right rule — a
  // work has a name — but without this the field is simply dropped from the
  // body, so a curator who deleted the title and also fixed the date would get
  // a success line and an unchanged title, with nothing saying so.
  const nameCleared = name === '';
  // An address the catalogue may not draw from — the server's rule
  // (`isDisplayablePictureUrl`) asked in the two halves it actually has, since
  // neither half answers for the other.
  //
  // The **legacy shape first**, and only that one. The column once held a
  // JSON-encoded `{"url": …}`, which the preview still decodes
  // (`PictureWithCredit`); asked raw it matches neither branch below — it is not
  // `http`, so it takes the local one and fails `/images/`. The cost would not
  // be a wrong picture but a locked dialog: the refusal feeds Save, so a curator
  // who opened the work to fix its *title* would find Save greyed out beside a
  // preview drawing that picture correctly. No stored row holds the shape today
  // (measured: 0 in `treasures` and 0 in `experiences`), which is what makes it
  // the kind of thing a split quietly drops.
  //
  // Decoded through `extractImageUrl` but only for that shape, because the rest
  // of what it does is a *rendering* concern rather than a validation one: it
  // resolves a stored `/images/…` path against the API's origin, and asking the
  // whole of it would refuse every local path — which is a value the endpoint
  // takes.
  const decoded = picture.startsWith('{') ? (extractImageUrl(picture) ?? picture) : picture;
  // A **remote** address is asked of `toThumbnailUrl`, the same question the
  // preview answers by drawing nothing, so the host list stays in one place
  // (`@tyr/shared/pictures`, ADR-0065) and the form cannot refuse a picture the preview would draw. A
  // **local** one is asked whether it is `/images/`, the one shape the drawing
  // side maps onto our API.
  const remote = /^https?:\/\//i.test(decoded);
  const pictureRefused = picture !== '' && (remote
    ? toThumbnailUrl(decoded, 250) === ''
    : !decoded.startsWith('/images/'));
  // More makers than the endpoint stores. `MakerList` stops a curator adding a
  // twenty-first, but nothing caps the import, so a work can *arrive* over the
  // line — and a work of twenty-one is exactly what `work-makers-unconfirmed`
  // puts at the top of its list.
  //
  // The bound is the endpoint's, and the endpoint's is on the **body**: `artists`
  // is optional there, so a title or a date on such a work is a request it takes.
  // The caller therefore asks this only of a save that sends the list — which is
  // not a nicety. Refusing every field would leave one exit, "take a maker off",
  // and that exit sends `artists`, which claims the column: `treasureWriter`
  // then keeps the row's list for good. Fixing a typo in a title would have
  // permanently dropped a maker the source supplied, frozen an order nobody
  // vouched for, and taken the work out of the count that asks somebody to.
  const tooManyMakers = makers.length > MAX_MAKERS;
  return { nameCleared, pictureRefused, tooManyMakers };
}

/** One end of the made date, as its date field holds it: the stored day while it is picked (`kept`), another typed in, or none. */
function useEndChoice(stored: Omit<MadeDate, 'until'> | null) {
  const offer: PickedDay | null = stored && { year: stored.year, month: stored.month, day: stored.day };
  const [pick, setPick] = useState<DayPick>(stored ? 'source' : 'unknown');
  const [typed, setTyped] = useState<TypedDay>(NOTHING_TYPED);
  const chosen = chosenDay(pick, offer, typed, EARLIEST_MADE_YEAR);
  const day: GivenDay | null | undefined = chosen && pick === 'source' ? { ...chosen, kept: true } : chosen;
  const changed = pick === 'other' || (pick === 'unknown' && stored !== null);
  const offerLabel = madeWords(stored && { ...stored, until: undefined }) ?? undefined;
  return { day, changed, field: { offer, offerLabel, pick, onPick: setPick, typed, onType: setTyped } };
}

/** The made date two ends give: null where the first is not known, undefined while either is not a day yet. */
function madeOf(first: GivenDay | null | undefined, last: GivenDay | null | undefined): GivenMade | null | undefined {
  if (first === null) return null;
  if (!first || last === undefined) return undefined;
  return last ? { ...first, until: last } : first;
}

/**
 * When the work was made: its one date or the first of a range, and the last
 * date, empty unless the work has one (#3354). Both are one fact, sent whole
 * once either changed and each is a day. A first date not known leaves no
 * range, and clears a stored date. A last date before the first is refused
 * here in words, by the rule the server holds it to (`correctedMade`).
 */
function useMadeChoice(stored: MadeDate | null) {
  const first = useEndChoice(stored);
  const last = useEndChoice(stored?.until ?? null);
  const undated = first.day === null;
  const made = madeOf(first.day, last.day);
  const backwards = made ? correctedMade(stored, made) === null : false;
  const redated = made !== undefined && (first.changed || (last.changed && !undated));
  return { first, last, undated, made, incomplete: made === undefined, backwards, redated };
}

/** A picture's address as a form holds it: what is typed, and whether it is new and one the catalogue may show. */
function usePictureChoice(stored: string | null) {
  const [picture, setPicture] = useState(stored ?? '');
  const typed = picture.trim();
  const before = (stored ?? '').trim();
  return { picture, setPicture, typed, stored: before, changed: typed !== before, refused: refusals('', typed).pictureRefused };
}

/** The work's fields as a form holds them: what was changed, and whether it can be sent. `startName` is a title typed already. */
export function useWorkFields(work: EditedWork, startName = work.name) {
  const [name, setName] = useState(startName);
  const [makers, setMakers] = useState<string[]>(work.artists);
  const [attributed, setAttributed] = useState<string[]>(work.attributedArtists);
  const madeChoice = useMadeChoice(work.made);
  const picture = usePictureChoice(work.imageUrl);
  const ownPicture = usePictureChoice(work.ownCopy?.imageUrl ?? null);
  // A claim on the makers with nothing changed: the curator vouching for an
  // order that was already right. Held apart from the list itself, because it
  // is the one thing the list cannot express.
  const [vouched, setVouched] = useState(false);

  // **Both sides tidied, or the comparison invents an edit.** The endpoint
  // stores a title as a person would type it — edges trimmed, a run of spaces
  // inside collapsed (`tidyLabel`, #835) — so what is typed is tidied before
  // it is compared and sent, and the stored value is tidied too: a row written
  // before the rule, or a title pasted off a wrapped line with two spaces over
  // a stored one with one, would otherwise differ from itself, and opening such
  // a work to save its *date* would send the title too and claim the column —
  // the source would stop writing it, a claim on a field nobody touched, which
  // is the one thing a claim must never be. Two stored works carried a run
  // before migration 047 (*St. John  on Patmos*), and the importer wrote what
  // the source sent.
  const trimmedName = tidyLabel(name);
  const storedName = tidyLabel(work.name);
  const { nameCleared, tooManyMakers } = refusals(trimmedName, '', makers);
  const renamed = !nameCleared && trimmedName !== storedName;
  // The makers by the same rule as the title: the endpoint tidies every one,
  // so a maker re-added off a wrapped line with two spaces is the stored maker,
  // and sending the list would claim `artists` over an edit nobody made — after
  // which the source stops writing the makers for good (ADR-0040).
  const tidiedMakers = makers.map(tidyLabel);
  // Which of them are held by attribution is part of the same claim (ADR-0320).
  const tidiedMarks = attributed.map(tidyLabel);
  const makersEdited = !sameOrder(tidiedMakers, work.artists.map(tidyLabel))
    || !sameNames(tidiedMarks, work.attributedArtists.map(tidyLabel));
  const makersClaimed = makersEdited || vouched;

  const correction: Correction = {
    ...(renamed ? { name: trimmedName } : {}),
    ...(makersClaimed ? { artists: tidiedMakers, ...(tidiedMarks.length > 0 ? { attributedArtists: tidiedMarks } : {}) } : {}),
    ...(madeChoice.redated ? { made: madeChoice.made } : {}),
    ...(picture.changed ? { imageUrl: picture.typed } : {}),
    ...(ownPicture.changed ? { copyImageUrl: ownPicture.typed } : {}),
  };
  const nothingToSave = Object.keys(correction).length === 0;
  // **A stored value that is already wrong blocks the field it belongs to and
  // nothing else.** Every bound the endpoint has is on the *body*, and each of
  // these columns is optional there, so it is validated only when the request
  // carries it — and each can be over the line without a curator doing
  // anything. `pictureRepair` sweeps `experiences` only, so an unshowable
  // stored picture on a work has no repair at all, and must not grey out Save
  // for that work's *title*.
  //
  // The exit a blanket refusal leaves is worse than the refusal: correcting the
  // field sends it, which claims the column, and the source stops writing it
  // for good. A curator fixing a typo in a title would freeze a date or a
  // picture they never meant to take ownership of.
  //
  // `nameCleared` is the exception and belongs on the other side of the line: it
  // is the one refusal here about an edit made *in this dialog*, and its field
  // is never sent — an emptied title makes `renamed` false — so "only where it
  // is sent" would silently drop it, which is the bug it was added to fix.
  const refused = nameCleared
    || [picture, ownPicture].some(each => each.refused && each.changed)
    || madeChoice.incomplete || madeChoice.backwards
    || (tooManyMakers && makersClaimed);

  return {
    correction, nothingToSave, refused,
    name, setName, makers, setMakers, attributed, setAttributed, madeChoice, picture, ownPicture, vouched, setVouched,
    nameCleared, tooManyMakers, makersEdited, makersClaimed,
  };
}

/**
 * The fields of a work: its title, makers, made date and picture. `adding` is a
 * work no reader sees yet: nobody is asked to vouch for its makers' order.
 */
export function WorkFields({ form, work, adding = false }: { form: ReturnType<typeof useWorkFields>; work: EditedWork; adding?: boolean }) {
  const {
    name, setName, makers, setMakers, attributed, setAttributed, madeChoice, picture, ownPicture, vouched, setVouched,
    nameCleared, tooManyMakers, makersEdited, makersClaimed,
  } = form;
  // What the vouch button says, and it says three different things: a claim
  // already staged, an empty list a curator is calling final, and the ordinary
  // "these are right as they stand".
  let vouchLabel = 'Confirm these makers';
  if (vouched) vouchLabel = 'Undo';
  else if (makers.length === 0) vouchLabel = 'Confirm: no maker is known';

  return (
    <>
      <TextField
        label="Title"
        autoFocus={adding}
        value={name}
        onChange={(e) => setName(e.target.value)}
        size="small"
        fullWidth
        error={nameCleared}
        helperText={nameCleared ? 'A work needs a title.' : undefined}
        slotProps={{ htmlInput: { maxLength: 500 } }}
      />

      <Stack spacing={0.5}>
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="caption" sx={{ fontWeight: 700, letterSpacing: '.06em' }}>
            MAKERS
          </Typography>
          {!adding && (
            <OrderChip
              claimed={makersClaimed}
              already={work.artistsCurated}
              count={makers.length}
            />
          )}
          <Stack sx={{ flex: 1 }} />
          {!adding && !work.artistsCurated && !makersEdited && (
            <Button size="small" onClick={() => setVouched(!vouched)} sx={{ textTransform: 'none' }}>
              {vouchLabel}
            </Button>
          )}
        </Stack>
        <MakerList
          makers={makers} attributed={attributed} onChange={setMakers} onAttributed={setAttributed} overCap={tooManyMakers}
        />
        {/* Said only where the order is a question. One maker has no order, and a
            sentence about how two names read is noise on a work that names one. */}
        {!adding && makers.length > 2 && (
          <Typography variant="caption" color="text.secondary">
            {`The first name leads: a row with one line reads “${creatorsBrief(makers, attributed, true)}” once the order is confirmed, and “${creatorsBrief(makers, attributed)}” until then.`}
          </Typography>
        )}
        {!adding && makers.length === 2 && (
          <Typography variant="caption" color="text.secondary">
            “A and B” says they made it together, not which of them leads. Drop one to say the other made it alone.
          </Typography>
        )}
      </Stack>

      {/* The date field every curator's date is picked in (`DayChoice`): the
          stored date as precisely as it is stored, "16th century" rather than
          a year that stands for it, and a year alone is enough for another. */}
      <DayChoice label="Made" {...madeChoice.first.field} withEra />
      {!madeChoice.undated && <DayChoice label="Last date" {...madeChoice.last.field} unknownLabel="Only one date" withEra />}
      {madeChoice.backwards && (
        <Typography variant="caption" color="error">The last date is before the first.</Typography>
      )}

      {work.ownCopy && (
        <PictureField
          label={`Picture of this museum’s own ${copyWord(work.treasureType)}`}
          choice={ownPicture} credit={work.ownCopy.imageCredit} alt={`${work.name}, ${work.ownCopy.museum}`}
          hint="A Wikimedia Commons file that only this museum shows. While this is empty, the museum shows the shared picture."
        />
      )}
      <PictureField
        label={work.ownCopy ? 'Shared picture' : 'Picture'}
        choice={picture} credit={work.imageCredit} alt={work.name}
        hint={work.ownCopy
          ? 'Every museum with no picture of its own shows this one.'
          : 'A Wikimedia Commons file or a picture we host, or empty for none.'}
      />
    </>
  );
}

/** A picture's address with the picture and its credit under it. The credit is the stored file's, so an address being typed has none until the save looks it up. */
function PictureField({ label, choice, credit, alt, hint }: {
  label: string; choice: ReturnType<typeof usePictureChoice>; credit?: ImageCredit | null; alt: string; hint: string;
}) {
  const { picture, setPicture, typed, stored, changed, refused } = choice;
  return (
    <Stack spacing={0.5}>
      <TextField
        label={label}
        value={picture}
        onChange={(e) => setPicture(e.target.value)}
        size="small"
        fullWidth
        spellCheck={false}
        placeholder="https://commons.wikimedia.org/wiki/Special:FilePath/…"
        error={refused}
        helperText={refused
          ? 'Not a picture this catalogue may show: a Wikimedia Commons file, or a path we host.'
          : hint}
        slotProps={{ htmlInput: { maxLength: 1000 }, inputLabel: { shrink: true } }}
      />
      {/* The trimmed value, which is what the refusal beside it is asked and
          what Save sends. `extractImageUrl` does not trim, so a pasted address
          with a trailing space — off a wiki page, off a document — draws
          nothing while the field stays black and Save stays live: the frame is
          a curator's only signal about an address, so a good one would read as
          a refused one. The same for a stored value carrying whitespace. */}
      <PictureWithCredit url={typed} credit={changed ? null : credit} alt={alt} width={250} />
      {changed && typed !== '' && !refused && (
        <Typography variant="caption" color="text.secondary">
          {stored
            ? 'A new file: its photographer is looked up on Commons when you save, and replaces the old credit.'
            : 'Its photographer is looked up on Commons when you save.'}
        </Typography>
      )}
    </Stack>
  );
}

/**
 * Where the makers stand: following the source, already claimed, or about to be.
 *
 * The chip is the state and the button beside it acts on the state, so the one
 * thing a curator cannot see from the list itself — whether anybody has vouched
 * for this order — is said in the block it belongs to.
 */
function OrderChip({ claimed, already, count }: {
  claimed: boolean;
  already: boolean;
  count: number;
}) {
  if (claimed) return <Chip size="small" color="primary" variant="outlined" label="confirmed on save" />;
  if (already) return <Chip size="small" color="primary" variant="outlined" label="order confirmed" />;
  if (count === 0) return <Chip size="small" variant="outlined" label="no maker recorded" />;
  return <Chip size="small" variant="outlined" label={count > 2 ? 'order not confirmed' : 'follows the source'} />;
}
