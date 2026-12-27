/**
 * How often the dump worker brings a copy built from a dump forward by itself,
 * which an admin may change (ADR-0195; the OpenStreetMap layer since ADR-0134
 * decision 6): every 1 to 30 days, or off, when builds are started by hand.
 *
 * A copy built from a dump is built again only once a newer dump is out and
 * the copy is older than its interval (`copyDue`), so its line says it updates
 * within that many days of a newer dump, not every that many days: English
 * Wikipedia's tables come once a month, and a copy of 1 November is current
 * on 30 November (#2716). A copy built from another copy is also rebuilt, at
 * once, when that copy moves (`followerStale`): readership when the redirects
 * are updated, and its line says so. The OpenStreetMap layer takes the daily
 * changes past it, so it updates every that many days. A copy only an admin
 * updates, such as the articles about houses or the pictures of Wikimedia
 * Commons, has no interval to choose (ADR-0300, ADR-0332).
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MenuItem, Select, Typography } from '@mui/material';
import { setDumpSchedule, type DumpsDumpsItem } from '../../api/admin/dumps';
import { queryKeys } from '../../api/queryKeys';

const OFF = 'off';
const DAYS = Array.from({ length: 30 }, (_, index) => index + 1);

export function DumpScheduleLine({ dump }: { dump: DumpsDumpsItem }) {
  const queryClient = useQueryClient();
  const schedule = dump.keeps?.schedule;
  const save = useMutation({
    mutationFn: (everyDays: number | null) => setDumpSchedule(dump.key, everyDays),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.dumps }),
  });
  if (!schedule) return null;
  if (schedule.defaultEveryDays === null) {
    return (
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
        Never updates itself: an admin starts each update
      </Typography>
    );
  }
  const value = schedule.everyDays === null ? OFF : String(schedule.everyDays);
  const byDump = !dump.keeps?.currentTo;
  const interval = (days: number) => {
    if (byDump) return days === 1 ? 'within a day' : `within ${days} days`;
    return days === 1 ? 'every day' : `every ${days} days`;
  };
  return (
    <Typography variant="caption" color="text.secondary" component="div" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.5 }}>
      Updates itself
      <Select
        size="small"
        variant="standard"
        value={value}
        disabled={save.isPending}
        onChange={event => save.mutate(event.target.value === OFF ? null : Number(event.target.value))}
        inputProps={{ 'aria-label': 'How often the worker updates it by itself' }}
        sx={{ fontSize: 'inherit' }}
      >
        <MenuItem value={OFF}>never (started by hand)</MenuItem>
        {DAYS.map(days => (
          <MenuItem key={days} value={String(days)}>
            {interval(days)}{days === schedule.defaultEveryDays ? ' (default)' : ''}
          </MenuItem>
        ))}
      </Select>
      {byDump && schedule.everyDays !== null && (dump.keeps?.followsInputs ? 'of a newer dump, and at once when a copy it reads is updated' : 'of a newer dump')}
      {save.error && <span role="alert">{save.error instanceof Error ? save.error.message : 'Not saved'}</span>}
    </Typography>
  );
}
