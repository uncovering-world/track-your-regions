/**
 * *Your data* (#591): what the two buttons save, and what a failed one says.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { getUsersMeExport, getUsersMeExportCsv } = vi.hoisted(() => ({ getUsersMeExport: vi.fn(), getUsersMeExportCsv: vi.fn() }));
vi.mock('../../api/client.generated', () => ({ getUsersMeExport, getUsersMeExportCsv }));

import { HANDOVER_MS } from '../../utils/saveFile';
import { YourDataSection } from './YourDataSection';

const JSON_BUTTON = { name: 'Download JSON' };
const CSV_BUTTON = { name: 'Download spreadsheet (CSV)' };
const DAY = new Date('2026-12-22T10:00:00Z');

const saved: { name: string; file: Blob }[] = [];
const files = new Map<string, Blob>();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout'], now: DAY, shouldAdvanceTime: true });
  saved.length = 0;
  files.clear();
  getUsersMeExport.mockReset();
  getUsersMeExportCsv.mockReset();
  URL.createObjectURL = vi.fn((file: Blob) => {
    files.set(`blob:${files.size}`, file);
    return `blob:${files.size - 1}`;
  });
  URL.revokeObjectURL = vi.fn((url: string) => { files.delete(url); });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    saved.push({ name: this.download, file: files.get(this.href) as Blob });
  });
  render(<QueryClientProvider client={new QueryClient()}><YourDataSection /></QueryClientProvider>);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('YourDataSection', () => {
  it('saves the whole answer as JSON a person can read, named by the day, and lets it go from memory', async () => {
    const answer = { format: 'track-your-regions-export', visits: [{ name: 'Тоскана' }] };
    getUsersMeExport.mockResolvedValue(answer);
    fireEvent.click(screen.getByRole('button', JSON_BUTTON));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe('track-your-regions-2026-12-22.json');
    expect(await saved[0].file.text()).toBe(JSON.stringify(answer, null, 2));
    expect(files.size).toBe(1);
    vi.advanceTimersByTime(HANDOVER_MS);
    expect(files.size).toBe(0);
  });

  it('saves the spreadsheet byte for byte as it was answered', async () => {
    const table = new Blob(['\uFEFFOn,Name\r\n'], { type: 'text/csv' });
    getUsersMeExportCsv.mockResolvedValue(table);
    fireEvent.click(screen.getByRole('button', CSV_BUTTON));

    await waitFor(() => expect(saved).toEqual([{ name: 'track-your-regions-2026-12-22.csv', file: table }]));
    expect(getUsersMeExport).not.toHaveBeenCalled();
  });

  it('says in words that a download failed, saves nothing, and asks for the same file again', async () => {
    getUsersMeExportCsv.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(new Blob(['x']));
    fireEvent.click(screen.getByRole('button', CSV_BUTTON));
    expect(await screen.findByText('The file was not downloaded. Your data is unchanged.')).toBeInTheDocument();
    expect(saved).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toMatch(/\.csv$/);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('starts no second download while one is on its way', async () => {
    getUsersMeExport.mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByRole('button', JSON_BUTTON));
    await waitFor(() => expect(screen.getByRole('button', CSV_BUTTON)).toBeDisabled());
  });
});
