/**
 * Taking an act back from the trail's own row (#958), with the buttons, the
 * rules and the sending a place's History has (`takeBacks.ts`, `useTakeBack`).
 *
 * The trail does not hold the place's history, so a row offers the button for
 * every act of a family that has a take-back, and the history is read when it
 * is pressed. Where a later act has moved on, nothing is sent and the row says
 * which: "Answered again by Anna on 12 November". An edit is asked of the
 * server at once, which knows what the history does not: a value a run moved,
 * and an act too old to be listed. A row that answered several
 * components opens the ones still to take back, each with its own button.
 */

import { useState, type ReactNode } from 'react';
import { Button, Typography } from '@mui/material';
import UndoIcon from '@mui/icons-material/Undo';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchCurationLog, type CurationLogEntry } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { AnswerRefusal } from '../shared/AnswerButton';
import type { ActEntry } from '../shared/CurationActTable';
import { LoadingSpinner } from '../shared/LoadingSpinner';
import { TakeBackButton } from '../shared/TakeBackButton';
import { actRows } from '../shared/actRows';
import { editTakeBack, offeredLabels, takeBackKey, takeBackLabel, takeBacksOf, whySettled, type TakeBack } from '../shared/takeBacks';
import { useTakeBack } from '../shared/useTakeBack';

/** The place's history as it stands now, whatever the cache holds: another curator may have answered since. */
const readNow = (placeId: number) => ({
  queryKey: queryKeys.experience.curationLog(placeId),
  queryFn: () => fetchCurationLog(placeId),
  staleTime: 0,
});

/** What the act of row `id` can still take back, or why nothing. */
function standing(id: number, log: readonly CurationLogEntry[], placeId: number): { acts: TakeBack[]; why: string | null } {
  const entry = log.find(row => row.id === id);
  // The history answers its newest acts only, so what came after an older one is not known here.
  if (!entry) return { acts: [], why: "The place's history lists only its newest acts, and this one is too old to check." };
  const acts = takeBacksOf(entry, log, placeId);
  return { acts, why: acts.length > 0 ? null : whySettled(entry, log, placeId) };
}

/** The components one act answered that can still be taken back, read as the row opens and again after each. */
function ItemChoices({ id, placeId, busy, onTake }: {
  id: number;
  placeId: number;
  busy: boolean;
  onTake: (act: TakeBack) => void;
}) {
  const log = useQuery(readNow(placeId));
  if (log.isPending) return <LoadingSpinner size={20} padding="4px 0" />;
  if (log.isError) return <Typography variant="body2" color="error">The place's history could not be read. Close this and try again.</Typography>;
  const { acts, why } = standing(id, log.data, placeId);
  if (why) return <Typography variant="body2" color="text.secondary">{why}</Typography>;
  return acts.map(act => (
    <TakeBackButton key={takeBackKey(act)} label={takeBackLabel(act)} busy={busy} onClick={() => onTake(act)} ownLine />
  ));
}

/** What a row taken back says: for an edit, also each field its sources give another value now than the old one. */
function takenBackLine(stands: readonly { field: string; value?: unknown }[]): string {
  if (stands.length === 0) return 'Taken back.';
  const now = actRows({ action: 'edited', kind_id: null, kind_name: null, details: Object.fromEntries(stands.map(({ field, value }) => [field, { old: null, new: value ?? null }])) })
    .map(({ fact, after }) => `${fact}: ${after}`);
  return `Taken back. The sources have changed since, and readers see their value now. ${now.join('. ')}`;
}

/** What the trail's table draws on a row for its take-back: the button, and what a press answered under it. */
export function useTrailTakeBack(): { button: (entry: ActEntry) => ReactNode; under: (entry: ActEntry) => ReactNode } {
  const queryClient = useQueryClient();
  const { take, busy, refusal } = useTakeBack();
  /** The row pressed last, whose answer is drawn. */
  const [pressed, setPressed] = useState<number | null>(null);
  /** The row whose several components are open to choose from. */
  const [choosing, setChoosing] = useState<number | null>(null);
  /** The rows taken back, each with what its line says. */
  const [done, setDone] = useState<Readonly<Record<number, string>>>({});

  /** Read the history, and answer the act still to take back; `wanted` names it where the row has several. */
  const check = (id: number, placeId: number, wanted?: TakeBack) => async (): Promise<TakeBack> => {
    const { acts, why } = standing(id, await queryClient.fetchQuery(readNow(placeId)), placeId);
    const act = wanted ? acts.find(one => takeBackKey(one) === takeBackKey(wanted)) : acts[0];
    if (!act) throw new Error(why ?? 'It has already been taken back.');
    return act;
  };

  const button = ({ id, place, action, details, region_id = null }: ActEntry): ReactNode => {
    if (!place || done[id]) return null;
    const labels = offeredLabels({ id, action, details, region_id }, place.id);
    if (labels.length === 0) return null;
    if (labels.length > 1) {
      return (
        <Button
          size="small"
          startIcon={<UndoIcon fontSize="small" />}
          disabled={busy}
          aria-expanded={choosing === id}
          aria-label={`Take back…: ${place.name}`}
          onClick={() => { setPressed(null); setChoosing(choosing === id ? null : id); }}
          sx={{ py: 0, minHeight: 24, textTransform: 'none', fontSize: '0.8125rem' }}
        >
          Take back…
        </Button>
      );
    }
    return (
      <TakeBackButton
        // The row's own cells name the component and its item beside the button.
        label={action === 'component_items_answered' ? 'Take back this answer' : labels[0]}
        placeName={place.name}
        busy={busy}
        onClick={() => {
          setPressed(id);
          setChoosing(null);
          take(place.id, editTakeBack({ id, action, details }) ?? check(id, place.id), ({ stands = [] }) => setDone(rows => ({ ...rows, [id]: takenBackLine(stands) })));
        }}
      />
    );
  };

  const under = ({ id, place }: ActEntry): ReactNode => {
    if (done[id]) return <Typography role="status" variant="body2" color="text.secondary">{done[id]}</Typography>;
    const refused = pressed === id && refusal !== null;
    if (!place || (choosing !== id && !refused)) return null;
    return (
      <>
        {refused && <AnswerRefusal reason={refusal} />}
        {choosing === id && (
          <ItemChoices
            id={id}
            placeId={place.id}
            busy={busy}
            onTake={(act) => { setPressed(id); take(place.id, check(id, place.id, act)); }}
          />
        )}
      </>
    );
  };
  return { button, under };
}
