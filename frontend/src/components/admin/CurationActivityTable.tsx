/**
 * The curation log as an admin audits it (#956): the audit table of
 * `CurationActTable`, one act a row with the fact it changed before and after,
 * the place with its picture and a way to open it.
 *
 * One table for both of the admin's reads of the log — a curator's activity
 * dialog and the feed across every curator (#611) — and the same rows a place's
 * History shows, so an act reads the same on every screen (#691). A row takes
 * its act back as the History does (`useTrailTakeBack`, #958), and an act its
 * row cannot take back says, once opened, where it can be (`takeBackNotes.ts`).
 */

import { Box, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { getCurationActivity, type CurationActivityFilters, type CuratorActivityEntry } from '../../api/admin';
import { queryKeys } from '../../api/queryKeys';
import { leadingNameOf } from '../../utils/displayName';
import { CuratePlaceButton } from '../curation/CuratePlaceButton';
import { CurationActTable, type ActEntry } from '../shared/CurationActTable';
import { LoadingSpinner } from '../shared/LoadingSpinner';
import { takeBackNote } from './takeBackNotes';
import { useTrailTakeBack } from './useTrailTakeBack';

/** How many of a batch's own acts open under it; the rest are counted. */
const BATCH_PAGE = 200;

/** The filter that keeps the acts a curator gave a reason for, by the same words on both trails (#959). */
export const WITH_WORDS = 'Only with the curator’s reason';

/** Who acted, as a reader can name them: a run's own merge has no curator, and says so. */
export function actorName(entry: Pick<CuratorActivityEntry, 'curator_id' | 'curator_name'>): string {
  const name = leadingNameOf(entry.curator_name);
  if (name) return name;
  return entry.curator_id === null ? 'The catalogue' : `User #${entry.curator_id}`;
}

function actEntryOf(entry: CuratorActivityEntry): ActEntry {
  return {
    id: entry.id,
    action: entry.action,
    details: entry.details,
    region_id: entry.region_id,
    region_name: entry.region_name,
    kind_id: entry.kind_id,
    kind_name: entry.kind_name,
    reason_code: entry.reason_code,
    created_at: entry.created_at,
    who: actorName(entry),
    batch: entry.batch,
    place: {
      id: entry.experience_id,
      name: entry.experience_name,
      imageUrl: entry.experience_image_url,
      credit: entry.experience_image_credit,
    },
  };
}

/**
 * What the trail around a batch's row is narrowed by: its curator, region,
 * period, search and whether the curator said why. The row counts the batch's places under those, so its
 * places are read under them too, and "on 3 places at once" opens to three.
 */
export type TrailNarrowing = Pick<CurationActivityFilters, 'curatorId' | 'regionId' | 'since' | 'before' | 'q' | 'withWords'>;

/** A batch's own acts, one place a row, read when its row opens (#957): the row's action, under the trail's narrowing. */
function BatchActs({ batchId, action, narrowedBy }: {
  batchId: string;
  action: CuratorActivityEntry['action'];
  narrowedBy: TrailNarrowing;
}) {
  const filters = { ...narrowedBy, batchId, action, limit: BATCH_PAGE, offset: 0 };
  const { data, isLoading, isError } = useQuery({
    queryKey: queryKeys.admin.curationActivity(filters),
    queryFn: () => getCurationActivity(filters),
  });
  if (isLoading) return <LoadingSpinner size={20} />;
  if (isError || !data) return <Typography variant="body2" color="error">Could not load this batch's places.</Typography>;
  const rest = data.total - data.activity.length;
  return (
    <>
      <CurationActivityTable activity={data.activity} narrowedBy={narrowedBy} />
      {rest > 0 && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>and {rest} more</Typography>}
    </>
  );
}

export function CurationActivityTable({ activity, showCurator = false, narrowedBy = {} }: {
  activity: CuratorActivityEntry[];
  /** The feed across curators names who acted; one curator's own log does not need to. */
  showCurator?: boolean;
  /** The trail's filters, which a batch's places are read under when its row opens. */
  narrowedBy?: TrailNarrowing;
}) {
  const takeBack = useTrailTakeBack();
  return (
    <CurationActTable
      entries={activity.map(actEntryOf)}
      variant="trail"
      showCurator={showCurator}
      // A batch is many places: its row opens none and takes nothing back, and its places are listed under it.
      rowActions={(entry) => !entry.batch && entry.place && (
        <>
          <CuratePlaceButton placeId={entry.place.id} name={entry.place.name} />
          {/* On a line of its own: beside *Curate* it pushes the column off the panel. */}
          <Box>{takeBack.button(entry)}</Box>
        </>
      )}
      rowUnder={takeBack.under}
      rowNote={({ batch, place, ...act }) => (batch || !place ? null : takeBackNote({ ...act, placeId: place.id }))}
      batchActs={(batch, entry) => <BatchActs batchId={batch.id} action={entry.action} narrowedBy={narrowedBy} />}
    />
  );
}
