/**
 * The navigation pane's search: regions, and the places inside them (#592).
 *
 * Two questions with one box. Regions are searched inside the world view the
 * reader is in — a region belongs to one. Experiences are searched across the
 * whole catalogue, because a name is a name wherever the object sits, and each
 * answer says whether this world view can open it;
 * `ExperienceSearchResults` carries that rule. Which of the two stands first is
 * `searchOrder`'s, and the list waits for both answers, so that a row about to be
 * pressed does not move when the second one comes.
 */

import { useState, useCallback } from 'react';
import { Box, TextField, ListItemText, Paper, CircularProgress, Typography, InputAdornment } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useQuery } from '@tanstack/react-query';
import { useNavigation } from '../hooks/useNavigation';
import { useAppAddress } from '../hooks/useAppAddress';
import { searchDivisions, searchRegions } from '../api';
import { searchExperiences, type ExperienceRegionRef, type ExperienceSearchResult } from '../api/experiences';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { openableRegion } from '../utils/openableRegion';
import { searchOrder, type SearchGroupKind } from '../utils/searchOrder';
import { ExperienceSearchResults, placeKey } from './ExperienceSearchResults';
import { SearchGroup, SearchOption } from './SearchOption';
import { useSearchList, type SearchAnswer } from './useSearchList';
import { SPOKEN_ONLY } from './shared/CopyButton';
import type { DivisionSearchResult } from '../api/divisions';
import type { RegionSearchResult } from '../api';
import { queryKeys } from '../api/queryKeys';

/** Enough to be a name rather than a letter, and what the API itself requires. */
const MIN_QUERY = 2;
/** A jump-to list, not a browse: the region's own list is where everything is. */
const EXPERIENCE_LIMIT = 10;

export function Search() {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 300);
  const { selectedWorldView, isCustomWorldView, setSelectedDivision, setSelectedRegion } = useNavigation();
  const { go } = useAppAddress();

  // Search divisions (GADM worldview)
  const { data: divisionResults = [], isLoading: divisionsLoading } = useQuery({
    queryKey: queryKeys.search.divisions(debouncedQuery, selectedWorldView?.id),
    queryFn: () => searchDivisions(debouncedQuery, selectedWorldView!.id),
    enabled: debouncedQuery.length >= MIN_QUERY && !!selectedWorldView && !isCustomWorldView,
    staleTime: 60000,
  });

  // Search regions (custom worldview)
  const { data: regionResults = [], isLoading: regionsLoading } = useQuery({
    queryKey: queryKeys.search.regions(debouncedQuery, selectedWorldView?.id),
    queryFn: () => searchRegions(selectedWorldView!.id, debouncedQuery),
    enabled: debouncedQuery.length >= MIN_QUERY && !!selectedWorldView && isCustomWorldView,
    staleTime: 60000,
  });

  // Search experiences — the whole catalogue, and so keyed on the query alone:
  // the same answer serves every world view, and which of its rows can be
  // opened is decided when they are drawn rather than when they are fetched.
  const { data: experienceSearch, isLoading: experiencesLoading } = useQuery({
    queryKey: queryKeys.search.experiences(debouncedQuery),
    queryFn: () => searchExperiences(debouncedQuery, EXPERIENCE_LIMIT),
    enabled: debouncedQuery.length >= MIN_QUERY,
    staleTime: 60000,
  });
  const experienceResults = experienceSearch?.results ?? [];

  const isLoading = (isCustomWorldView ? regionsLoading : divisionsLoading) || experiencesLoading;

  const handleSelectDivision = useCallback((division: DivisionSearchResult) => {
    setSelectedDivision({
      id: division.id,
      name: division.name,
      parentId: division.parentId,
      hasChildren: division.hasChildren,
      focusBbox: division.focusBbox,
      anchorPoint: division.anchorPoint,
    });
    setQuery('');
  }, [setSelectedDivision]);

  const handleSelectRegion = useCallback((region: RegionSearchResult) => {
    setSelectedRegion({
      id: region.id,
      worldViewId: selectedWorldView!.id,
      name: region.name,
      description: region.description,
      parentRegionId: region.parentRegionId,
      color: region.color,
      hasSubregions: region.hasSubregions,
      usesHull: region.usesHull,
      focusBbox: region.focusBbox,
      landBbox: region.landBbox,
      anchorPoint: region.anchorPoint,
    });
    setQuery('');
  }, [setSelectedRegion, selectedWorldView]);

  /**
   * Open the card where this world view holds it: one address, written whole.
   *
   * The region is not selected here first — the address *is* the selection
   * (`useAddressedRegion`), and writing both would be two steps for one thing
   * the visitor did. Pushed rather than replaced, so Back returns to where the
   * search was typed, and named, so the link reads as the place from the start
   * rather than after the list has answered.
   */
  const handleSelectExperience = useCallback(
    (result: ExperienceSearchResult, region: ExperienceRegionRef) => {
      go({
        worldViewId: region.world_view_id,
        regionId: region.id,
        experienceId: result.id,
        pointId: null,
        kindId: null,
      }, { names: { region: region.name, experience: result.name } });
      setQuery('');
    },
    [go],
  );

  /** The default world view owns no regions, so nothing is openable under it. */
  const openableWorldViewId = isCustomWorldView ? selectedWorldView?.id ?? null : null;

  const regionRows = isCustomWorldView
    ? regionResults.map(region => ({ key: `r${region.id}`, name: region.name, path: region.path, open: () => handleSelectRegion(region) }))
    : divisionResults.map(division => ({ key: `r${division.id}`, name: division.name, path: division.path, open: () => handleSelectDivision(division) }));
  // The words themselves too: an answer that was opened empties the box, and the list goes with them.
  const isAsked = query.length >= MIN_QUERY && debouncedQuery.length >= MIN_QUERY;
  const { groups, ...regionGroups } = searchOrder(debouncedQuery, regionRows, experienceResults);
  const placeRows = experienceResults.map((result) => {
    const region = openableRegion(result.regions, openableWorldViewId);
    return { key: placeKey(result), open: region ? () => handleSelectExperience(result, region) : undefined };
  });
  const { root, listId, isOpen, isShown, activeId, mark, show, onKeyDown, onBlur } = useSearchList(isAsked, isAsked && !isLoading
    ? groups.flatMap((group): SearchAnswer[] => (group === 'places' ? placeRows : regionGroups[group]))
    : []);
  const found = regionRows.length + experienceResults.length;
  const isAnswered = isOpen && isAsked && !isLoading;

  return (
    <Paper ref={root} elevation={0} sx={{ position: 'relative' }} onKeyDown={onKeyDown} onBlur={onBlur}>
      <TextField
        fullWidth
        size="small"
        placeholder="Find a region or a place"
        value={query}
        onChange={(e) => { setQuery(e.target.value); show(); }}
        onClick={show}
        inputProps={{
          role: 'combobox',
          autoComplete: 'off',
          'aria-label': 'Find a region or a place',
          'aria-autocomplete': 'list',
          'aria-expanded': isShown,
          'aria-controls': isShown ? listId : undefined,
          'aria-activedescendant': activeId,
        }}
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon color="action" />
            </InputAdornment>
          ),
          endAdornment: isLoading ? (
            <InputAdornment position="end">
              <CircularProgress size={20} />
            </InputAdornment>
          ) : null,
        }}
      />

      {isShown && (
        <Paper
          id={listId}
          role="listbox"
          aria-label="Regions and places found"
          tabIndex={-1}
          elevation={3}
          sx={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 1000,
            maxHeight: 300,
            overflow: 'auto',
          }}
        >
          {groups.map(group => (group === 'places' ? (
            <ExperienceSearchResults
              key={group}
              results={experienceResults}
              worldViewId={openableWorldViewId}
              mark={mark}
              onSelect={handleSelectExperience}
            />
          ) : regionGroups[group].length > 0 && (
            <SearchGroup key={group} heading={regionHeading(group, isCustomWorldView)}>
              {regionGroups[group].map(({ key, name, path, open }) => (
                <SearchOption key={key} id={mark.idOf(key)} isActive={mark.activeKey === key} onClick={open}>
                  <ListItemText primary={name} secondary={pathAbove(path, name)} secondaryTypographyProps={{ noWrap: true, fontSize: '0.75rem' }} />
                </SearchOption>
              ))}
            </SearchGroup>
          )))}
        </Paper>
      )}

      {/* Stands empty until there is something to say: a reader is told only of what changes in it. */}
      <div role="status">
        {isAnswered && found > 0 && <Box component="span" sx={SPOKEN_ONLY}>{found === 1 ? '1 result' : `${found} results`}</Box>}
        {isAnswered && found === 0 && (
          <Paper elevation={3} sx={{ position: 'absolute', top: '100%', left: 0, right: 0, p: 2, zIndex: 1000 }}>
            <Typography variant="body2" color="text.secondary" align="center">
              No results found
            </Typography>
          </Paper>
        )}
      </div>
    </Paper>
  );
}

function regionHeading(group: Exclude<SearchGroupKind, 'places'>, isCustomWorldView: boolean): string {
  const regions = isCustomWorldView ? 'Regions' : 'Divisions';
  return group === 'similar' ? `${regions} with a similar name` : regions;
}

/** Where a region lies: its path without its own name, which stands above it, and nothing at the top of the world. */
function pathAbove(path: string | undefined, name: string): string | undefined {
  if (path === name) return undefined;
  return path?.endsWith(` > ${name}`) ? path.slice(0, -` > ${name}`.length) : path;
}
