/**
 * A run's details in Sync History show what the run said as it completed
 * (#3556), and nothing in its place for a run that did not.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SyncLog } from '../../api/admin';

const { run } = vi.hoisted(() => ({ run: { value: {} as unknown } }));
vi.mock('../../api/admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/admin')>()),
  getSyncLogs: vi.fn(async () => ({ logs: [run.value], total: 1, limit: 10, offset: 0 })),
  getSyncLogDetails: vi.fn(async () => ({ ...(run.value as object), error_details: null, component_items: null, live_requests: null, paid_questions: null })),
}));

import { SyncHistoryPanel } from './SyncHistoryPanel';

const LINE = 'Complete: 1855 created, 111 updated, 1 unchanged (0 held), 0 missing, 0 errors. Articles read of places that may be a home: 11679';

function houses(overrides: Partial<SyncLog>): SyncLog {
  return {
    id: 224, source_id: 21, source_name: "Famous people's houses", started_at: '2026-12-24T09:00:00Z',
    completed_at: '2026-12-24T09:40:00Z', status: 'success', total_fetched: 1967, total_created: 1855, total_updated: 111,
    total_unchanged: 1, total_missing: 0, total_curated_conflicts: 0, total_held: 0, total_filtered: 0, total_errors: 0,
    mode: 'preview', detection_skipped_reason: null, withdrawal_skipped_reason: null, admission_sweep_skipped_reason: null,
    closing_line: LINE, triggered_by: 1, triggered_by_name: 'admin', has_changeset: false, changeset_lost: false,
    stopped_by_restart: false, pass_log_id: null, pass_source_name: null, copies_read: null, ...overrides,
  };
}

async function openDetails() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><SyncHistoryPanel /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'View run details' }));
  await screen.findByText('Fetched', { selector: '.MuiDialogContent-root *' });
}

describe('the closing line in the run history', () => {
  beforeEach(() => { run.value = houses({}); });

  it('is shown in the details of a run that completed', async () => {
    await openDetails();

    expect(screen.getByText(LINE)).toBeInTheDocument();
  });

  it('has nothing in its place on a run that was cancelled', async () => {
    run.value = houses({ status: 'cancelled', closing_line: null });
    await openDetails();

    expect(screen.queryByText(/^Complete:/)).toBeNull();
  });
});
