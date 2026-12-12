/**
 * The curate dialog's Countries field (#2135, mock M2): the countries a place
 * is in, under its Location, and for a place its pin alone places a ▾ menu of
 * the countries it may be set to, each ticked where it is in it and saying
 * why it is offered: its pin is there, a source names it, how far its nearest
 * region lies. Victoria Falls reads "Zambia, Zimbabwe": its pin is in Zambia
 * and UNESCO names both. The menu opens only where it can change something:
 * more than one country is offered, or its pin lies in a region of no country
 * (the Maiden Tower, in the Caspian Sea). A place its outline, its line or its
 * parts place shows its countries and what placed it there, with no menu:
 * Kourion, most of it in Akrotiri and Dhekelia, with OpenStreetMap's credit for
 * the outline.
 *
 * A change of the ticks opens the step the border card takes
 * (`BorderCountriesCard`): Now and After you save, one row per country, a
 * region menu where a chosen country has several regions near its pin, how the
 * curator knows, and one button that records it: "Save: Cyprus, in Nicosia".
 * The answer is the card's (`POST /experiences/:id/border-countries`), and is
 * taken back from the place's history.
 */

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { alpha, Box, Checkbox, Link, ListItemText, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { COUNTRY_REASON_CODES } from '@tyr/shared/curationLog';

import { answerBorderCountries, fetchPlaceCountries, type PlaceCountries } from '../../../api/curation';
import { queryKeys } from '../../../api/queryKeys';
import { useReviewAnswer } from '../../../hooks/useReviewAnswer';
import { distanceLabel } from '../../../utils/moveDescription';
import { worldViewList } from '../../../utils/worldViewList';
import { AnswerButton, AnswerRefusal } from '../../shared/AnswerButton';
import { ReasonPick, saveLabel, type PickedReason } from '../../shared/ReasonPick';
import { HelpHint } from '../HelpHint';
import { ReadFold } from '../ReadFold';
import { asksRegion, listed, pinPlace, regionOf, RegionPick, savedWords, type Choice } from './countryChoices';

type Reason = (typeof COUNTRY_REASON_CODES)[number];

const DISPUTED = 'This border is disputed. Set what is on the ground, not who should hold it.';
const OSM_COPYRIGHT = 'https://www.openstreetmap.org/copyright';

/** A source as a curator knows it: "UNESCO", "Wikidata". */
const sourceName = (scheme: PlaceCountries['sources'][number]['scheme']) => (scheme.startsWith('whc') ? 'UNESCO' : 'Wikidata');

/** Each source and the countries it names, every record of one source taken together. */
function namedBy(data: PlaceCountries): Map<string, string[]> {
  const named = new Map<string, string[]>();
  for (const source of data.sources) {
    const name = sourceName(source.scheme);
    named.set(name, [...new Set([...(named.get(name) ?? []), ...source.countries.map(country => country.name)])]);
  }
  return named;
}

/** What places a place its pin does not: "Its outline places it", "Its parts place it". */
const groundPlaces = (ground: PlaceCountries['ground']) => (ground === 'parts' ? 'Its parts place it' : `Its ${ground} places it`);

/** "Its pin is in Zambia, and UNESCO names Zambia and Zimbabwe": what placed it, in one sentence. */
function placedWords(data: PlaceCountries): string {
  if (data.stated) return 'A curator set its countries, which its history can take back.';
  if (data.ground !== 'pin') {
    const where = data.ground !== 'parts' && data.largest ? `, and most of it lies in ${data.largest.name}` : '';
    return `${groundPlaces(data.ground)}${where}.`;
  }
  const said = [`Its pin is in ${pinPlace(data.pin) ?? 'no region'}`];
  for (const [source, countries] of namedBy(data)) said.push(`${source} names ${listed(countries)}`);
  const last = said.pop();
  return said.length > 0 ? `${said.join(', ')}, and ${last}.` : `${last}.`;
}

/** Why a country is offered: "Its pin is in Zambia · UNESCO names it", "UNESCO names it · 80 m from its pin". */
function whyOffered(data: PlaceCountries, choice: Choice): string {
  const naming = [...namedBy(data)].filter(([, countries]) => countries.includes(choice.country.name)).map(([source]) => source);
  const why = [
    ...(choice.pinned ? [`Its pin is in ${choice.country.name}`] : []),
    ...(naming.length > 0 ? [`${listed(naming)} ${naming.length > 1 ? 'name' : 'names'} it`] : []),
    ...(!choice.pinned && choice.leaves[0] ? [`${distanceLabel(choice.leaves[0].metres)} from its pin`] : []),
  ];
  return why.join(' · ');
}

/** Whether the menu can change anything: more than one country is offered, or its pin is in a region of no country. */
function setsCountries(data: PlaceCountries): boolean {
  return data.ground === 'pin' && data.choices.length > 0 && (data.choices.length > 1 || !data.pin?.country);
}

/** The countries ticked as it stands: those of the countries offered it is in now. */
function tickedNow(data: PlaceCountries): number[] {
  const now = new Set(data.countries.map(country => country.id));
  return data.choices.filter(choice => now.has(choice.country.id)).map(choice => choice.country.id);
}

/** A value the save takes away, marked (rule 9). */
function Removed({ children }: { children: string }) {
  return (
    <Box component="span" sx={{ px: 0.5, borderRadius: 0.5, fontWeight: 600, bgcolor: theme => alpha(theme.palette.error.main, 0.08) }}>
      {children}
    </Box>
  );
}

/** Now and after the save, one row per country: two countries may each hold a region of one name (Nicosia). */
function NowAfter({ data, chosen, picked }: { data: PlaceCountries; chosen: readonly Choice[]; picked: Record<number, number> }) {
  const inNow = (id: number) => data.now.filter(leaf => leaf.country?.id === id).map(leaf => leaf.name);
  const shown = data.choices.filter(choice => chosen.includes(choice) || inNow(choice.country.id).length > 0);
  return (
    <ReadFold
      folded={false}
      field="Country"
      columns={['Now', 'After you save']}
      rows={shown.map(choice => {
        const now = inNow(choice.country.id);
        const after = chosen.includes(choice) ? regionOf(choice, picked)?.name : undefined;
        return {
          label: choice.country.name,
          cells: [now.length > 0 ? `In ${now.join(', ')}` : 'Not in it', after ? `In ${after}` : <Removed>Not in it</Removed>],
        };
      })}
    />
  );
}

/** What changing the ticks records: the table, a region menu where one is asked, the reason and one Save. */
function SetStep({ experienceId, regionId, data, chosen, onSaved }: {
  experienceId: number; regionId: number | null; data: PlaceCountries; chosen: readonly Choice[]; onSaved: () => void;
}) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [reason, setReason] = useState<PickedReason<Reason> | null>(null);
  const queryClient = useQueryClient();
  // A saved answer re-reads the place, its field and the region's list, as every answer of the dialog does.
  const answering = useReviewAnswer({ placeId: experienceId, regionId, waitsForQueue: false });
  const busy = answering.busy;
  const save = () => {
    if (!reason) return;
    const regionIds = chosen.filter(asksRegion).flatMap(choice => regionOf(choice, picked)?.id ?? []);
    answering.press({
      send: () => answerBorderCountries(experienceId, {
        countryIds: chosen.map(choice => choice.country.id),
        ...(regionIds.length > 0 ? { regionIds } : {}),
        reasonCode: reason.reasonCode,
        ...(reason.note ? { note: reason.note } : {}),
      }),
      outcome: (answered) => (answered.placementFailed
        ? `It could not be re-placed into ${worldViewList(answered.placementFailedWorldViews)}. Tell an admin.`
        : undefined),
      onSaved,
      // Placement moved it since, or its ground places it now: the field is read again.
      onRefused: () => queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeCountries(experienceId) }),
    });
  };
  return (
    <Stack spacing={1.75} sx={{ mt: 1.5, pt: 1.5, borderTop: 1, borderColor: 'divider' }}>
      <NowAfter data={data} chosen={chosen} picked={picked} />
      {chosen.filter(asksRegion).map(choice => (
        <RegionPick
          key={choice.country.id} choice={choice} value={regionOf(choice, picked)?.id} disabled={busy}
          onChange={(id) => setPicked(before => ({ ...before, [choice.country.id]: id }))}
        />
      ))}
      <ReasonPick label="How do you know?" reasons={COUNTRY_REASON_CODES} value={reason} onChange={setReason} disabled={busy} />
      <AnswerRefusal reason={answering.refusal} />
      <Stack direction="row" alignItems="center" justifyContent="flex-end" spacing={2}>
        <Typography variant="body2" color="text.secondary">You can undo it from its history.</Typography>
        <AnswerButton variant="contained" busy={busy} disabled={!reason} onClick={save}>
          {saveLabel(savedWords(chosen, picked))}
        </AnswerButton>
      </Stack>
    </Stack>
  );
}

/** What the ⓘ says: why its ground and not a curator sets its countries, or that the line is disputed; null for none. */
function infoOf(data: PlaceCountries): string | null {
  if (data.ground !== 'pin') return `${groundPlaces(data.ground)}, so its countries are not set here.`;
  return data.disputed ? DISPUTED : null;
}

/**
 * The hint under the field, with an ⓘ where the line between the countries
 * offered is disputed, or where its ground and not a curator sets them.
 */
function Hint({ data }: { data: PlaceCountries }) {
  const info = infoOf(data);
  const label = data.ground === 'pin' ? 'This border is disputed' : 'Why its countries are not set here';
  return (
    <>
      {placedWords(data)}
      {info && <> <HelpHint icon="info" label={label} text={info} /></>}
    </>
  );
}

/** One place's Countries field, read for it; nothing until it is read, or where no base layer names its countries. */
export function PlaceCountriesField({ experienceId, regionId }: { experienceId: number; regionId: number | null }) {
  const read = useQuery({
    queryKey: queryKeys.curation.placeCountries(experienceId),
    queryFn: () => fetchPlaceCountries(experienceId),
    staleTime: 0,
  });
  const [ticked, setTicked] = useState<number[] | null>(null);
  const data = read.data;
  if (!data || data.worldViewId === null || data.ground === 'none') return null;
  const names = data.countries.map(country => country.name).join(', ') || 'None';
  if (!setsCountries(data)) {
    return (
      <Box>
        <TextField label="Countries" value={names} fullWidth size="small" slotProps={{ input: { readOnly: true } }} helperText={<Hint data={data} />} />
        {(data.ground === 'outline' || data.ground === 'line') && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mx: 1.75, mt: 0.25 }}>
            {data.ground === 'outline' ? 'Outline: ' : 'Line: '}
            <Link href={OSM_COPYRIGHT} target="_blank" rel="noopener noreferrer" color="inherit">© OpenStreetMap contributors</Link>
          </Typography>
        )}
      </Box>
    );
  }
  const before = tickedNow(data);
  const ids = ticked ?? before;
  const chosen = data.choices.filter(choice => ids.includes(choice.country.id));
  const changed = chosen.length > 0 && (ids.length !== before.length || ids.some(id => !before.includes(id)));
  const nameOf = (id: number) => data.choices.find(choice => choice.country.id === id)?.country.name ?? '';
  return (
    <Box>
      <TextField
        select label="Countries" fullWidth size="small" value={ids} helperText={<Hint data={data} />}
        slotProps={{
          select: {
            multiple: true,
            renderValue: (value) => (value as number[]).map(nameOf).sort().join(', ') || 'None',
          },
        }}
        onChange={(event) => setTicked(event.target.value as unknown as number[])}
      >
        {data.choices.map(choice => (
          <MenuItem key={choice.country.id} value={choice.country.id}>
            <Checkbox size="small" checked={ids.includes(choice.country.id)} sx={{ py: 0 }} />
            <ListItemText primary={choice.country.name} secondary={whyOffered(data, choice)} />
          </MenuItem>
        ))}
      </TextField>
      {changed && (
        <SetStep key={ids.join(',')} experienceId={experienceId} regionId={regionId} data={data} chosen={chosen} onSaved={() => setTicked(null)} />
      )}
    </Box>
  );
}
