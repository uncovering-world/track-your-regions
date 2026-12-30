import { memo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Box, Button, IconButton, InputAdornment, TextField } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import TuneIcon from '@mui/icons-material/Tune';
import { fetchExperienceKinds } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../hooks/useAuth';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import { useKindsOfRegion } from '../../hooks/useKindCounts';
import { useNavigation } from '../../hooks/useNavigation';
import { usePlacesHere, usePlacesUnderOthers } from '../../hooks/usePlacesUnderOthers';
import type { KindTypeEntry } from '../../utils/kindTypeIndex';
import { typeLabelFor } from '../../utils/experienceTypes';
import { ChoiceMenu } from '../shared/ChoiceMenu';
import { PastYearControl } from '../shared/PastYearControl';
import { usePastYearShown } from '../shared/pastYear';
import { useMenuField } from '../../hooks/useMenuField';

interface PlaceFiltersProps {
  /** The curator's way to add a place here; absent for everybody else. */
  onAdd?: () => void;
}

/**
 * The name of a kind the region holds none of. The kind chosen goes with the traveller, so Archaeology
 * comes along to Azerbaijan, whose places have no such kind to take the name from.
 */
function useAbsentKind(kindId: number | null): string | undefined {
  const { data } = useQuery({ queryKey: queryKeys.experiences.kinds, queryFn: fetchExperienceKinds, staleTime: 300_000, enabled: kindId !== null });
  return kindId === null ? undefined : data?.find(kind => kind.id === kindId)?.name;
}

/**
 * What to list of the region's places. The map shows the same. Its counts are read off the whole list,
 * and the list under it is drawn at every step of a scroll, so it is drawn only when it changes itself.
 */
export const PlaceFilters = memo(function PlaceFilters({ onAdd }: PlaceFiltersProps) {
  const { isAuthenticated } = useAuth();
  const { placeFilter, setPlaceFilter, kindTypeIndex, narrowKind, experiences, allKindsCut } = useExperienceContext();
  const { selectedRegion } = useNavigation();
  const { countIn } = usePlacesUnderOthers();
  const every = usePlacesHere();
  // A list that ends early holds some of a kind, and the region's own counts say how many there are.
  const [asksCounts, setAsksCounts] = useState(false);
  const held = useKindsOfRegion(selectedRegion, allKindsCut && asksCounts);
  const [typing, setTyping] = useState(placeFilter.name !== '');
  const { field: nameField, takeFocus } = useMenuField();
  const [isYearShown, askYear] = usePastYearShown();

  const kinds = [...kindTypeIndex].filter(([name]) => name !== '');
  const chosen = kinds.find(([, entry]) => entry.kindId === placeFilter.kindId);
  const absent = useAbsentKind(chosen ? null : placeFilter.kindId);
  // The switch is the people's own: with every kind on screen it is theirs that it narrows.
  const people = placeFilter.kindId === null ? kinds.find(([, entry]) => entry.offer.worldwide !== null) : chosen;
  const countOf = (entry: KindTypeEntry) => {
    const whole = allKindsCut ? held?.[entry.kindId] : entry.size;
    return whole === undefined ? undefined : whole - countIn(entry.kindId);
  };
  const hasNew = experiences.some(place => place.is_new);

  return (
    <>
      <Box role="group" aria-label="What to list" sx={{
        display: 'flex', flexWrap: { sm: 'wrap' }, gap: 1, '& > *': { flexShrink: 0 },
        // A phone keeps them on one line, scrolled to the panel's very edges.
        mx: { xs: -2, sm: 0 }, px: { xs: 2, sm: 0 }, py: { xs: 0.5, sm: 0 }, my: { xs: -0.5, sm: 0 }, overflowX: { xs: 'auto', sm: 'visible' }, scrollbarWidth: 'none',
      }}>
        <ChoiceMenu
          label={chosen?.[0] ?? absent ?? 'All kinds'}
          onOpen={() => setAsksCounts(true)}
          options={[
            { key: 'all', label: 'All kinds', count: every, on: placeFilter.kindId === null, pick: () => setPlaceFilter({ kindId: null }) },
            ...kinds.map(([name, entry]) => ({
              key: name, label: name, count: countOf(entry), on: entry.kindId === placeFilter.kindId, pick: () => setPlaceFilter({ kindId: entry.kindId }),
            })),
            ...(absent === undefined ? [] : [{ key: 'absent', label: absent, count: 0, on: true, pick: () => {} }]),
          ]}
        />
        {chosen && <TypeChoice name={chosen[0]} entry={chosen[1]} />}
        {people && people[1].offer.worldwide !== null && (
          <Toggle
            on={people[1].offer.active.worldwide}
            onClick={() => narrowKind(people[0], { ...people[1].offer.active, worldwide: !people[1].offer.active.worldwide })}
          >
            {chosen ? 'Known worldwide' : 'People known worldwide'}
          </Toggle>
        )}
        {isAuthenticated && <Toggle on={placeFilter.notSeen} onClick={() => setPlaceFilter({ notSeen: !placeFilter.notSeen })}>Not seen yet</Toggle>}
        <ChoiceMenu
          label={placeFilter.onlyNew ? 'More choices (1 on)' : 'More choices'}
          icon={<Badge variant="dot" color="primary" invisible={!placeFilter.onlyNew}><TuneIcon fontSize="small" /></Badge>}
          options={[
            ...(hasNew ? [{ key: 'new', label: 'Only what is new', on: placeFilter.onlyNew, pick: () => setPlaceFilter({ onlyNew: !placeFilter.onlyNew }) }] : []),
            { key: 'name', label: 'Find by name', pick: () => { setTyping(true); takeFocus(); } },
            ...(isAuthenticated ? [{ key: 'year', label: 'As of a past year', pick: askYear }] : []),
          ]}
          last={onAdd && { key: 'add', label: 'Add a place', pick: onAdd }}
        />
      </Box>
      {typing && (
        <TextField
          size="small"
          fullWidth
          inputRef={nameField}
          placeholder="Find by name"
          value={placeFilter.name}
          onChange={event => setPlaceFilter({ name: event.target.value })}
          sx={{ mt: 1 }}
          slotProps={{
            htmlInput: { 'aria-label': 'Find by name' },
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton size="small" aria-label="Stop finding by name" onClick={() => { setPlaceFilter({ name: '' }); setTyping(false); }}>
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />
      )}
      {isAuthenticated && isYearShown && <Box sx={{ mt: 1 }}><PastYearControl /></Box>}
    </>
  );
});

/** One type of the chosen kind, or any: only cathedrals, only natural sites (#589). */
function TypeChoice({ name, entry: { kindId, offer } }: { name: string; entry: KindTypeEntry }) {
  const { narrowKind } = useExperienceContext();
  const { countIn } = usePlacesUnderOthers();
  if (offer.types.length === 0) return null;
  const { active } = offer;
  const pick = (type: string | null) => () => narrowKind(name, { ...active, type });
  const listed = (type: string | null, count: number) => count - countIn(kindId, new Map([[name, { ...active, type }]]));
  return (
    <ChoiceMenu
      label={active.type === null ? 'Any type' : typeLabelFor(kindId, active.type)}
      options={[
        { key: 'any', label: 'Any type', count: listed(null, offer.size), on: active.type === null, pick: pick(null) },
        ...offer.types.map(({ type, count }) => ({ key: type, label: typeLabelFor(kindId, type), count: listed(type, count), on: active.type === type, pick: pick(type) })),
      ]}
    />
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      variant="outlined"
      color="inherit"
      aria-pressed={on}
      startIcon={on ? <CheckIcon /> : undefined}
      onClick={onClick}
      sx={on ? { bgcolor: 'action.selected', borderColor: 'text.primary' } : undefined}
    >
      {children}
    </Button>
  );
}
