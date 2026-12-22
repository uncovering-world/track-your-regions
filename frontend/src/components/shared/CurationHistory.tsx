/**
 * A place's curation history, folded until a curator opens it, and the one act
 * the history itself offers: undoing a merge (#1247, ADR-0046 decision 5,
 * ADR-0086). A merge is recorded on the place that stayed, and that row is
 * where a curator who finds two places wrongly made one takes them apart.
 *
 * What an entry reads as — the chip naming each act and the line under it — is
 * `curationLog.ts`, presentation the admin panel reads too.
 *
 * A near pair's *part of* or *two places* is taken back from its row the same
 * way (#1991), whether the pass read it off Wikidata or a curator gave it: the
 * pair is asked about again on the review queue. So is a place a curator took
 * out of a kind (#3084), from its card or a crowded city's window: it is put
 * back into the kind as the card's put-back puts it.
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
import UndoIcon from '@mui/icons-material/Undo';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from './AnswerButton';
import {
  fetchCurationLog, takeBackCatalogueRefusal, takeBackKeepOut, takeBackMergeProposal, takeBackPointItem, takeBackSeriesAnswer,
  undoPlaceMerge, undoSeparation, type CurationLogEntry,
} from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { worldViewList } from '../../utils/worldViewList';
import { leadingNameOf } from '../../utils/displayName';
import { LoadingSpinner } from './LoadingSpinner';
import { CurationActTable, type ActEntry } from './CurationActTable';
import {
  catalogueActor, takeableItems, takeableKeepOut, takeablePair, takeableSeriesAnswer, undoableMerge, undoableSeparation,
  type TakeableItem,
} from './curationLog';
import { placeInSentence } from '@tyr/shared/commemorates';

interface CurationHistoryProps {
  experienceId: number;
  /** The region the dialog was opened in, whose lists an undo changes. */
  regionId: number | null;
}

/** The one act a history row offers to undo: a merge (ADR-0086), or a separation (ADR-0144). */
type UndoableAct = { merge: number } | { separation: number };

function undoableAct(entry: CurationLogEntry, log: readonly CurationLogEntry[], placeId: number): UndoableAct | null {
  const mergeId = undoableMerge(entry, log, placeId);
  if (mergeId !== null) return { merge: mergeId };
  const separationId = undoableSeparation(entry, log, placeId);
  return separationId === null ? null : { separation: separationId };
}

/** The words of a take-back button: the component, then the item it was confirmed as, or the catalogue said it is not. */
function takeBackLabel(item: TakeableItem): string {
  const point = item.point ?? `component #${item.recordId}`;
  const label = item.label ?? item.item;
  return item.refusal ? `Take back: ${point} is not ${label}` : `Take back: ${point} ← ${label}`;
}

/** What a History row offers beside its act: undoing a merge or a separation, taking back an item or a pair's answer. */
function HistoryActions({
  onUndo, undoLabel = 'Undo this merge', takeBacks = [], onTakeBack, onTakeBackAnswer, busy,
}: {
  /** Present on a merge, or a separation (ADR-0144), this place can still undo. */
  onUndo?: () => void;
  undoLabel?: string;
  /** The confirmed component items, and the catalogue's refusals (#3139), this row can still take back (#1317). */
  takeBacks?: TakeableItem[];
  onTakeBack?: (item: TakeableItem) => void;
  /** Present on a pair's answer (#1991), a series answer (#2126) or a keep-out (#3084) this place can still take back. */
  onTakeBackAnswer?: () => void;
  /** A take-back of the history's is in flight: the pressed one works, the rest wait (#2718). */
  busy: boolean;
}) {
  const sx = { py: 0, textTransform: 'none', fontSize: '0.7rem' } as const;
  return (
    <>
      {onUndo && (
        <AnswerButton size="small" startIcon={<UndoIcon fontSize="small" />} busy={busy} onClick={onUndo} sx={sx}>
          {undoLabel}
        </AnswerButton>
      )}
      {takeBacks.map(item => (
        <AnswerButton
          key={`${item.recordId}:${item.item}`}
          size="small"
          startIcon={<UndoIcon fontSize="small" />}
          busy={busy}
          onClick={() => onTakeBack?.(item)}
          sx={{ ...sx, display: 'flex' }}
        >
          {takeBackLabel(item)}
        </AnswerButton>
      ))}
      {onTakeBackAnswer && (
        <AnswerButton size="small" startIcon={<UndoIcon fontSize="small" />} busy={busy} onClick={onTakeBackAnswer} sx={sx}>
          Take back this answer
        </AnswerButton>
      )}
    </>
  );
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
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  // Read when the history is opened, not with the dialog.
  const logQuery = useQuery({
    queryKey: queryKeys.experience.curationLog(experienceId),
    queryFn: () => fetchCurationLog(experienceId),
    enabled: open,
    staleTime: 30_000,
  });

  // Every take-back here is an answer of the curate dialog's (#2718): it re-reads the place,
  // its list and the queue, where a pair or a candidate is asked about again, and each names
  // what else it touched. The history itself is read afresh after each.
  // What a saved answer did beyond itself, as a re-placement that failed: said under the history.
  const [notice, setNotice] = useState<string | null>(null);
  const answer = useReviewAnswer({
    placeId: experienceId, regionId, scope: 'history', waitsForQueue: false, onDone: (message) => setNotice(message ?? null),
  });
  const historyRead = () => queryClient.invalidateQueries({ queryKey: queryKeys.experience.curationLogAll });

  // The folded place is a place again, back in every list and on the map with the kinds it
  // brought; this one holds less. Its own card, and any address that was led from it to this
  // place, are read afresh. Undoing a separation folds the place it made back into this one,
  // which holds its kind again; the other's card and address answer with this.
  const otherRead = (otherId: number) => {
    queryClient.invalidateQueries({ queryKey: queryKeys.experience.one(otherId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.experience.survivor(otherId) });
    historyRead();
  };
  const startUndo = (act: UndoableAct) => ('merge' in act
    ? answer.press({ send: () => undoPlaceMerge(act.merge), onSaved: ({ foldedId }) => otherRead(foldedId) })
    : answer.press({ send: () => undoSeparation(act.separation), onSaved: ({ separatedId }) => otherRead(separatedId) }));
  // The item the row showed goes with the component's record: a history read before another
  // curator changed it is refused rather than taking the newer item off. The component has
  // no item again, and its candidate is open again in the queue, marked (#1336). A refusal
  // the catalogue made on Jev's reading opens its candidate again the same way (#3139).
  const takeBack = ({ recordId, item, refusal }: TakeableItem) => answer.press({
    send: () => (refusal
      ? takeBackCatalogueRefusal(experienceId, recordId, item)
      : takeBackPointItem(experienceId, recordId, item)),
    onSaved: historyRead,
  });
  // The pair is open again, and asked about again in the queue.
  const takeBackPair = (proposalId: number) => answer.press({
    send: () => takeBackMergeProposal(experienceId, proposalId), onSaved: historyRead,
  });
  // The place stands as its sources say again, its group's parts gone, and is asked again in the queue.
  const takeBackSeries = (answerLogId: number) => answer.press({
    send: () => takeBackSeriesAnswer(experienceId, answerLogId),
    outcome: (data) => (data.placementFailed
      ? `It could not be re-placed into ${worldViewList(data.placementFailedWorldViews)}. Tell an admin.`
      : undefined),
    onSaved: () => { historyRead(); invalidateExperiences(queryClient, { experienceId }); },
  });

  // The place is back in the kind, on its lists and its map, as the card's put-back puts it.
  const takeBackKept = (membershipId: number, keptOutLogId: number) => answer.press({
    send: () => takeBackKeepOut(experienceId, membershipId, keptOutLogId),
    outcome: (data) => (data.placementFailed
      ? `It could not be re-placed into ${worldViewList(data.placementFailedWorldViews)}. Tell an admin.`
      : undefined),
    onSaved: () => { historyRead(); invalidateExperiences(queryClient, { experienceId }); },
  });

  const takeBackAnswerOf = (entry: CurationLogEntry, pair: number | null, series: number | null, kept: number | null) => {
    if (pair !== null) return () => takeBackPair(pair);
    if (kept !== null) return () => takeBackKept(kept, entry.id);
    return series === null ? undefined : () => takeBackSeries(series);
  };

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
        <AnswerRefusal reason={answer.refusal} />
        {notice && <Alert severity="warning" sx={{ py: 0 }} onClose={() => setNotice(null)}>{notice}</Alert>}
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
              rowActions={(row) => {
                const entry = log.find(e => e.id === row.id)!;
                const own = entry.folded_id === null;
                const act = own ? undoableAct(entry, log, experienceId) : null;
                const pair = own ? takeablePair(entry, log) : null;
                const series = own && takeableSeriesAnswer(entry, log) ? entry.id : null;
                const kept = own ? takeableKeepOut(entry) : null;
                return (
                  <HistoryActions
                    onUndo={act === null ? undefined : () => startUndo(act)}
                    undoLabel={act !== null && 'separation' in act ? 'Undo this separation' : 'Undo this merge'}
                    takeBacks={own ? takeableItems(entry, log) : []}
                    onTakeBack={takeBack}
                    onTakeBackAnswer={takeBackAnswerOf(entry, pair, series, kept)}
                    busy={answer.busy}
                  />
                );
              }}
            />
          )}
        </Box>
      </Collapse>
    </>
  );
}
