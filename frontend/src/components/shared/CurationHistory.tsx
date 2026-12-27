/**
 * A place's curation history, folded until a curator opens it, and the acts
 * the history itself takes back, the first of them a merge (#1247, ADR-0046
 * decision 5, ADR-0086). A merge is recorded on the place that stayed, and that
 * row is where a curator who finds two places wrongly made one takes them apart.
 *
 * What an entry reads as — the chip naming each act and the line under it — is
 * `curationLog.ts`, presentation the admin panel reads too. Which acts a row
 * can take back is `takeBacks.ts`, and sending one `useTakeBack`, which the
 * admin's trail shares (#958).
 *
 * A near pair's *part of* or *two places* is taken back from its row the same
 * way (#1991), whether the pass read it off Wikidata or a curator gave it: the
 * pair is asked about again on the review queue. So is a place a curator took
 * out of a kind (#3084), from its card or a crowded city's window: it is put
 * back into the kind as the card's put-back puts it.
 *
 * An edit puts its old values back from its row (#958) while they stand as it
 * left them; one with none to put back says why once opened (`editNote`).
 *
 * A place a merge folded another entry into reads that entry's history too
 * (#1366): what was decided about it came along with what the merge moved, a
 * pin among them. Those rows say which entry they were about and offer nothing
 * to undo — the merge row above them is where the merge itself is undone.
 */

import { useState } from 'react';
import { Alert, Box, Button, Chip, Collapse, Divider, Typography } from '@mui/material';
import HistoryIcon from '@mui/icons-material/History';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { useQuery } from '@tanstack/react-query';
import { AnswerRefusal } from './AnswerButton';
import { fetchCurationLog, type CurationLogEntry } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { leadingNameOf } from '../../utils/displayName';
import { LoadingSpinner } from './LoadingSpinner';
import { CurationActTable, type ActEntry } from './CurationActTable';
import { catalogueActor } from './curationLog';
import { TakeBackButton } from './TakeBackButton';
import { editNote, takeBackKey, takeBackLabel, takeBacksOf } from './takeBacks';
import { useTakeBack } from './useTakeBack';
import { placeInSentence } from '@tyr/shared/commemorates';

interface CurationHistoryProps {
  experienceId: number;
  /** The region the dialog was opened in, whose lists an undo changes. */
  regionId: number | null;
}

/** Where an edit with no button is changed back by hand, read inside the Curate dialog. */
const IN_THIS_WINDOW = 'Change it back in this window.';
const IN_THE_WORKS = "Change it back in the museum's list of works, on the work's own picture.";

/** Why an edit's row has no button; a row about an entry since merged in offers nothing and says nothing of it. */
function historyNote(row: ActEntry): string | null {
  if (row.about) return null;
  return editNote(row, row.action === 'work_edited' ? IN_THE_WORKS : IN_THIS_WINDOW);
}

/** A History entry as the audit table reads it: who acted, and the folded entry it was about. */
function actEntryOf(entry: CurationLogEntry): ActEntry {
  return {
    id: entry.id,
    action: entry.action,
    details: entry.details,
    kind_id: entry.kind_id,
    kind_name: entry.kind_name,
    reason_code: entry.reason_code,
    created_at: entry.created_at,
    // A curator who set no display name, or a blank one, is still somebody; the
    // catalogue's own acts are nobody's (ADR-0086, ADR-0141).
    who: catalogueActor(entry) ?? leadingNameOf(entry.curator_name) ?? 'A curator',
    about: entry.folded_id === null ? undefined : `${placeInSentence(entry.folded_name || 'an entry')} (#${entry.folded_id}), since merged into this place`,
    batchOf: entry.batch?.count,
  };
}

export function CurationHistory({ experienceId, regionId }: CurationHistoryProps) {
  const [open, setOpen] = useState(false);

  // Read when the history is opened, not with the dialog.
  const logQuery = useQuery({
    queryKey: queryKeys.experience.curationLog(experienceId),
    queryFn: () => fetchCurationLog(experienceId),
    enabled: open,
    staleTime: 30_000,
  });
  const { take, busy, refusal } = useTakeBack({ placeId: experienceId, regionId });

  const log = logQuery.data ?? [];
  return (
    <>
      <Divider sx={{ my: 2 }} />
      <Button
        size="small"
        startIcon={<HistoryIcon />}
        endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
        onClick={() => setOpen(!open)}
        sx={{ mb: 1, textTransform: 'none', color: 'text.secondary' }}
      >
        Curation History
        {log.length > 0 && (
          <Chip
            label={log.length}
            size="small"
            sx={{ ml: 0.75, height: 18, fontSize: '0.65rem', '& .MuiChip-label': { px: 0.5 } }}
          />
        )}
      </Button>

      <Collapse in={open}>
        <AnswerRefusal reason={refusal} />
        <Box sx={{ maxHeight: 240, overflowY: 'auto' }}>
          {logQuery.isLoading && (
            <LoadingSpinner size={20} padding="8px 0" />
          )}
          {logQuery.isError && (
            <Alert severity="error" sx={{ py: 0 }}>
              Failed to load history
            </Alert>
          )}
          {logQuery.data && log.length === 0 && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', py: 1 }}>
              No curation history yet.
            </Typography>
          )}
          {log.length > 0 && (
            <CurationActTable
              entries={log.map(actEntryOf)}
              variant="history"
              rowNote={historyNote}
              rowActions={(row) => takeBacksOf(log.find(e => e.id === row.id)!, log, experienceId).map(act => (
                <TakeBackButton
                  key={takeBackKey(act)}
                  label={takeBackLabel(act)}
                  busy={busy}
                  onClick={() => take(experienceId, act)}
                  ownLine={act.of === 'item'}
                />
              ))}
            />
          )}
        </Box>
      </Collapse>
    </>
  );
}
