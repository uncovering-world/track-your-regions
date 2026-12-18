/** Browse the check's snapshot. Selections belong to the answer, not the
 * visible page, so filtering cannot implicitly accept or discard a place. */
import { useState } from 'react';
import { Box, Checkbox, Link, MenuItem, Pagination, Stack, TextField, Typography } from '@mui/material';
import type { SeriesCandidates, SeriesQuestion } from '../../api/curation';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { placeLine } from './parts/partWords';
import { distanceLabel } from '../../utils/moveDescription';

const PAGE = 10;
type Props = {
  data: SeriesCandidates;
  question: SeriesQuestion;
  selection?: {
    linked: ReadonlySet<number>;
    added: ReadonlySet<string>;
    change: (key: number | string, checked: boolean) => void;
    busy: boolean;
  };
};

export function SeriesParts({ data, question, selection }: Props) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const known = new Map(question.members.map(m => [m.place.id, m]));
  const needle = search.trim().toLowerCase();
  const matches = data.candidates.filter(c => {
    const member = c.memberId === null ? undefined : known.get(c.memberId);
    if (filter === 'existing' && !member) return false;
    if (filter === 'missing' && (c.memberId !== null || c.reason)) return false;
    return [c.item, c.label, member?.place.name].some(v => v?.toLowerCase().includes(needle));
  });
  const start = (page - 1) * PAGE;
  return (
    <Stack spacing={1.25}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField size="small" fullWidth label="Find a part" value={search}
          onChange={event => { setSearch(event.target.value); setPage(1); }} />
        <TextField select size="small" label="Show" sx={{ minWidth: 170 }} value={filter}
          onChange={event => { setFilter(event.target.value); setPage(1); }}>
          <MenuItem value="all">All parts ({data.candidates.length})</MenuItem>
          <MenuItem value="existing">In catalogue</MenuItem>
          <MenuItem value="missing">Ready to add</MenuItem>
        </TextField>
      </Stack>
      {!matches.length && <Typography variant="body2">No matching parts.</Typography>}
      <Box sx={{ borderRadius: 1, overflow: 'hidden' }}>
        {matches.slice(start, start + PAGE).map(c => {
          const member = c.memberId === null ? undefined : known.get(c.memberId);
          const title = member?.place.name ?? c.label ?? c.item;
          const reason = c.reason ?? (c.memberId !== null && !member?.inScope ? 'Unavailable in your scope' : null);
          const checked = !reason && (member ? selection?.linked.has(member.place.id) : selection?.added.has(c.item));
          const url = wikidataItemUrl(c.item);
          const status = member ? 'In catalogue' : 'New place';
          return (
            <Box key={c.item} sx={{ display: 'flex', alignItems: 'start', gap: 1, px: 1.25, py: 1,
              bgcolor: checked ? 'action.selected' : 'action.hover', borderBottom: 1, borderColor: 'divider' }}>
              {selection && (
                <Checkbox size="small" sx={{ p: 0.75, m: -0.75 }} checked={Boolean(checked)} disabled={selection.busy || !!reason}
                  slotProps={{ input: { 'aria-label': title } }}
                  onChange={event => selection.change(c.memberId ?? c.item, event.target.checked)} />
              )}
              <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography variant="body2" fontWeight={600}>{title}</Typography>
                <Typography variant="caption" component="div" color="text.secondary">
                  {reason ?? status}
                  {member && <> · {placeLine(member.place)}</>}
                  {member?.place.waiting && ' · awaiting review'}
                  {member && member.distanceM !== null && ` · ${distanceLabel(member.distanceM)} from pin`}
                  {!member && c.latitude !== null && c.longitude !== null &&
                    ` · ${c.latitude.toFixed(5)}, ${c.longitude.toFixed(5)}`}
                  {url && <> · <Link href={url} target="_blank" rel="noopener noreferrer">{c.item} ↗</Link></>}
                </Typography>
              </Box>
            </Box>
          );
        })}
      </Box>
      {matches.length > PAGE && (
        <Pagination size="small" count={Math.ceil(matches.length / PAGE)} page={page}
          onChange={(_, next) => setPage(next)} siblingCount={0} />
      )}
    </Stack>
  );
}
