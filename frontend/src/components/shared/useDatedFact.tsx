/**
 * What corrects one dated fact of a place on the curate dialog's Dates section
 * (#3353, ADR-0302), whatever draws it: the fact as the one read of them all
 * gives it, the form that adds or changes a period (`PeriodDialog`), the act
 * that takes one off, and what a refusal says. `DatedFactRows` draws the facts
 * held from one day until another, `FoundingEdit` a founding and `KindStarts`
 * when the place became what its kinds offer it as.
 */

import { useState, type ReactElement, type ReactNode } from 'react';
import { Alert } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DatedFact, DatedFactReason } from '@tyr/shared/datedFacts';
import { changeDatedFact, fetchDatedFacts, type DatedFactChangeBody, type HeldDatedFact, type Period } from '../../api/datedFacts';
import { queryKeys } from '../../api/queryKeys';
import { ApiError } from '../../api/fetchUtils';
import type { PickedDay } from './DayChoice';
import type { PickedReason } from './ReasonPick';
import { PeriodDialog, type SaidPeriod } from './PeriodDialog';

export interface DatedFactProps {
  experienceId: number;
  name: string;
  /** The region the curator has open, which the log names (#863). */
  regionId?: number | null;
  onAnswered: () => void;
}

/**
 * Every dated fact of the place, one read however many draw it. `unread` where
 * it failed, until a read succeeds: the Dates section says so once, and
 * nothing it holds is drawn for a curator to correct.
 */
export function useDatedFacts(experienceId: number) {
  const read = useQuery({ queryKey: queryKeys.curation.datedFacts(experienceId), queryFn: () => fetchDatedFacts(experienceId) });
  return { read, unread: read.isFetched && !read.isSuccess };
}

interface DatedFactEdit {
  /** The fact as it was last read, once for each kind on a fact of a kind; none until it is read. */
  held: HeldDatedFact[];
  /** Whether the read failed (`useDatedFacts`): only an open form and a refusal are drawn then. */
  unread: boolean;
  /** Whether an act is on its way: its answer closes the form, and would close a new one, so none is opened meanwhile. */
  busy: boolean;
  /** Open the form on a period of the fact, or to add one. */
  open: (held: HeldDatedFact, period: Period | null) => void;
  remove: (held: HeldDatedFact, period: Period, why: PickedReason<DatedFactReason>) => void;
  /** Why the last act was refused, where no form is open to say it. */
  refused: ReactElement | null;
  form: ReactElement | null;
}

/** `effect` is what the form shows of the day chosen (`PeriodDialog`). */
export function useDatedFact(
  fact: DatedFact, { experienceId, name, regionId, onAnswered }: DatedFactProps, effect?: (held: HeldDatedFact, from: PickedDay | null) => ReactNode,
): DatedFactEdit {
  const queryClient = useQueryClient();
  const { read, unread } = useDatedFacts(experienceId);
  // The fact the form is on and the period it changes, null while it adds one; null while it is closed.
  const [editing, setEditing] = useState<{ held: HeldDatedFact; period: Period | null } | null>(null);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.datedFacts(experienceId) });
    // A ruin that spans a gap closes it, and a founding moves the standing it started: the standing is read again too.
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeStanding(experienceId) });
  };
  const change = useMutation({
    mutationFn: (body: DatedFactChangeBody) => changeDatedFact(experienceId, body),
    onSuccess: () => {
      refresh();
      setEditing(null);
      onAnswered();
    },
    // A refusal can mean the list changed meanwhile: read it again. A 409 names a period no longer there,
    // so the form closes and the curator chooses from the list read again; a 400 keeps what they typed.
    onError: (error) => {
      refresh();
      if (error instanceof ApiError && error.status === 409) setEditing(null);
    },
  });

  const said = ({ of }: HeldDatedFact, why: PickedReason<DatedFactReason>) => ({
    fact, ...(of ? { of: { kindId: of.kindId } } : {}),
    reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}), ...(regionId ? { regionId } : {}),
  });
  const remove: DatedFactEdit['remove'] = (held, seen, why) => change.mutate({ act: 'remove', seen, ...said(held, why) });
  const save = (held: HeldDatedFact, seen: Period | null, period: SaidPeriod | null, why: PickedReason<DatedFactReason>) => {
    if (seen && !period) return remove(held, seen, why);
    if (period) change.mutate(seen ? { act: 'change', seen, period, ...said(held, why) } : { act: 'add', period, ...said(held, why) });
  };

  return {
    held: read.data?.facts.filter((one) => one.fact === fact) ?? [],
    unread,
    busy: change.isPending,
    open: (held, period) => {
      change.reset();
      setEditing({ held, period });
    },
    remove,
    refused: change.isError && !editing
      ? <Alert severity="error" sx={{ mt: 1, flexBasis: '100%' }}>Could not change it: {change.error.message}</Alert> : null,
    form: editing && (
      <PeriodDialog
        held={editing.held} name={name} editing={editing.period} busy={change.isPending} error={change.error}
        effect={effect && ((from) => effect(editing.held, from))}
        onSave={(period, why) => save(editing.held, editing.period, period, why)} onClose={() => setEditing(null)}
      />
    ),
  };
}
