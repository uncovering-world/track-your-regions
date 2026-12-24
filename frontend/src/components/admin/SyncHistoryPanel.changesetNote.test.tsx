/**
 * Tests for how the run card explains a per-object record that is missing or
 * short.
 *
 * A missing changeset has three causes with three different meanings and the
 * card distinguishes them: an initial sync (creates, no updates), whose
 * non-zero Created tile would otherwise sit over "No changes recorded for this
 * run"; a run whose changeset write failed, which leaves the lost-changeset
 * marker; and a run that predates the feature entirely. The fourth case is a
 * record that is there and short — the insert goes in batches with no
 * transaction around them, so part of a run's changeset can land under the same
 * lost-changeset marker — which `has_changeset` alone cannot tell from a whole
 * one and which needs a note of its own. The marker is the evidence in every
 * case it is present, ahead of `has_changeset` and of the counters (#523).
 * A fifth is a run the server was restarted under, whose counters were written
 * as it went and whose record never was (#1131).
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { changesetNote, skippedNotes } from './SyncHistoryPanel';
import type { SyncLog } from '../../api/admin';

function log(overrides: Partial<SyncLog> = {}) {
  return {
    id: 1,
    source_id: 1,
    source_name: 'UNESCO World Heritage Sites',
    started_at: '2026-07-26T14:00:00Z',
    completed_at: '2026-07-26T14:03:59Z',
    status: 'partial',
    total_fetched: 1248,
    total_created: 0,
    total_updated: 0,
    total_unchanged: 0,
    total_missing: 0,
    total_curated_conflicts: 0,
    total_held: 0,
    total_filtered: 0,
    total_errors: 0,
    mode: 'live',
    detection_skipped_reason: null,
    withdrawal_skipped_reason: null,
    admission_sweep_skipped_reason: null,
    closing_line: null,
    has_changeset: false,
    changeset_lost: false,
    stopped_by_restart: false,
    triggered_by: null,
    triggered_by_name: null,
    ...overrides,
  } as SyncLog;
}

describe('changesetNote', () => {
  it('says nothing when the run kept a record', () => {
    expect(changesetNote(log({ has_changeset: true, total_created: 12 }))).toBeNull();
  });

  it('says the record is short when part of it landed', () => {
    // The insert goes in batches of 500 with no transaction around them: a
    // failure on the third batch of run 68's 1272 rows leaves a thousand
    // committed, so `has_changeset` is true and the marker is stamped anyway.
    // Read off `has_changeset` alone, the dialog would draw that list with no
    // note beside a Held tile saying 1,272.
    render(<>{changesetNote(log({
      has_changeset: true,
      total_held: 1272,
      changeset_lost: true,
    }))}</>);

    expect(screen.getByText(/could not be written in full/i)).toBeInTheDocument();
  });

  it('says nothing when there was genuinely nothing to record', () => {
    // Every row came through unchanged: "No changes recorded" is accurate
    expect(changesetNote(log({ total_unchanged: 1247 }))).toBeNull();
  });

  it('explains an initial sync that created rows but kept no record', () => {
    // The first run of every source: created 1247, updated 0. Gating on
    // total_updated would leave this one showing "Created: 1,247" above
    // "No changes recorded for this run" with nothing to explain it.
    render(<>{changesetNote(log({ total_created: 1247 }))}</>);

    expect(screen.getByText(/predates change provenance/i)).toBeInTheDocument();
    expect(screen.queryByText(/not comparable/i)).not.toBeInTheDocument();
  });

  it('adds the comparability note only when the old counter is non-zero', () => {
    render(<>{changesetNote(log({ total_created: 32, total_updated: 68 }))}</>);

    expect(screen.getByText(/predates change provenance/i)).toBeInTheDocument();
    expect(screen.getByText(/not comparable/i)).toBeInTheDocument();
  });

  it('calls a failed changeset write what it is, not an old run', () => {
    render(<>{changesetNote(log({
      total_updated: 5,
      changeset_lost: true,
    }))}</>);

    expect(screen.getByText(/could not be written/i)).toBeInTheDocument();
    expect(screen.queryByText(/predates change provenance/i)).not.toBeInTheDocument();
  });

  it('calls a lost changeset what it is on a run that only held', () => {
    // Run 68's shape with its insert failed: nothing created, changed or
    // missing, 1272 held. Gating on the three older counters would read that
    // as "nothing happened" under a Held tile saying 1,272.
    render(<>{changesetNote(log({
      total_held: 1272,
      changeset_lost: true,
    }))}</>);

    expect(screen.getByText(/could not be written/i)).toBeInTheDocument();
  });

  it('believes the marker over the counters when every counter reads 0', () => {
    // A gated run from before migration 038 that held every row and lost its
    // record: the migration leaves marker runs unfilled, so Held reads 0 with
    // the rest. The marker is only ever stamped when records existed and did
    // not land, so it is the evidence, and the counters are not.
    render(<>{changesetNote(log({
      total_unchanged: 1272,
      changeset_lost: true,
    }))}</>);

    expect(screen.getByText(/could not be written/i)).toBeInTheDocument();
  });

  it('counts a refused claim as something that happened, too', () => {
    // The same gap for the other refusal: a run whose only events were three
    // curated conflicts, and whose record of them was lost.
    render(<>{changesetNote(log({
      total_curated_conflicts: 3,
      changeset_lost: true,
    }))}</>);

    expect(screen.getByText(/could not be written/i)).toBeInTheDocument();
  });
});

describe('changesetNote on a run whose record is still in memory, or was lost with it', () => {
  it('says the record never left memory, not that the run predates change provenance', () => {
    // A museum run killed 412 of 1,083 in: its counters were written as it
    // went (#1131), its changeset only ever at the close, which never came.
    // Read off the counters and has_changeset, it is an old run.
    render(<>{changesetNote(log({
      status: 'failed',
      total_fetched: 1083,
      total_created: 37,
      total_updated: 12,
      stopped_by_restart: true,
    }))}</>);

    expect(screen.getByText(/restarted under this run/i)).toBeInTheDocument();
    expect(screen.getByText(/never left memory/i)).toBeInTheDocument();
    expect(screen.queryByText(/predates change provenance/i)).not.toBeInTheDocument();
  });

  it('says a run still going has its record still to write', () => {
    // Its counters are written as it goes; read off them and has_changeset
    // while it runs, it too would be an old run.
    render(<>{changesetNote(log({ status: 'running', completed_at: null, total_created: 37, total_updated: 12 }))}</>);

    expect(screen.getByText(/still going/i)).toBeInTheDocument();
    expect(screen.queryByText(/predates change provenance/i)).not.toBeInTheDocument();
  });

  it('says so even for a run stopped before it counted anything', () => {
    render(<>{changesetNote(log({ status: 'failed', total_fetched: 0, stopped_by_restart: true }))}</>);

    expect(screen.getByText(/restarted under this run/i)).toBeInTheDocument();
  });
});

describe('skippedNotes', () => {
  it('says nothing about a run that refused nothing', () => {
    expect(skippedNotes(log())).toEqual([]);
  });

  it('names each guard that refused, apart, with its own reason', () => {
    // A museum run always carries the first — its source is ranked, so absence
    // is a lower rank and not a delisting — and carries the second only on a
    // run that saw too little of the works to say what left (ADR-0044). Folded
    // into one sentence the second would hide behind the first on every run.
    const notes = skippedNotes(log({
      detection_skipped_reason: 'source is ranked, not authoritative: absence means a lower rank, not a delisting',
      withdrawal_skipped_reason: 'this run placed 291 of the 1301 works the catalogue offers at the 100 museums it admits (22.4%), below the 90% floor',
    }));

    expect(notes).toEqual([
      { label: 'Missing detection skipped', reason: expect.stringContaining('source is ranked') },
      { label: 'Withdrawals skipped', reason: expect.stringContaining('291 of the 1301 works') },
    ]);
  });

  it('names a skipped admission sweep beside the other guards (#751)', () => {
    const notes = skippedNotes(log({
      detection_skipped_reason: 'source is ranked, not authoritative: absence means a lower rank, not a delisting',
      admission_sweep_skipped_reason: 'admitted 12 of the previous 100 (12%), below the 50% floor',
    }));

    expect(notes).toEqual([
      { label: 'Missing detection skipped', reason: expect.stringContaining('source is ranked') },
      { label: 'Admission sweep skipped', reason: expect.stringContaining('below the 50% floor') },
    ]);
  });

  it('carries the withdrawal note alone where detection ran', () => {
    // Not a museum shape today, and the note must not depend on it: a future
    // authoritative source with a contents floor would refuse one and not the other.
    expect(skippedNotes(log({ withdrawal_skipped_reason: 'below the 90% floor' }))).toEqual([
      { label: 'Withdrawals skipped', reason: 'below the 90% floor' },
    ]);
  });
});
