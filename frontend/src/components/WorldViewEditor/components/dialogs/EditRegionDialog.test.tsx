import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppThemeProvider } from '../../../../theme';
import { ApiError } from '../../../../api/fetchUtils';
import type { UpdateRegionBody } from '../../../../api/regions';
import type { Region } from '../../../../types';
import { EditRegionDialog } from './EditRegionDialog';

const europe = { id: 1, worldViewId: 5, name: 'Europe', description: null, parentRegionId: null, color: '#3366cc' } as Region;
const iberia = {
  id: 2, worldViewId: 5, name: 'Iberia', description: null, parentRegionId: 1, color: '#cc6633', usesHull: false,
} as Region;

/** Artsakh as the editor reads it once closed (#2891): its period, and when its closing was recorded. */
const artsakh = {
  id: 3, worldViewId: 5, name: 'Artsakh', description: null, parentRegionId: 1, color: '#996633', usesHull: false,
  period: { from: { year: 1991, month: null, day: null }, until: { year: 2024, month: 1, day: 1 } },
  closed: true, closingRecordedAt: '2026-12-13T10:00:00Z',
} as Region;

function renderDialog(onSave: (changes: UpdateRegionBody) => Promise<unknown>, region: Region = iberia) {
  const onClose = vi.fn();
  render(
    <AppThemeProvider>
      <EditRegionDialog region={region} regions={[europe, region]} onClose={onClose} onSave={onSave} />
    </AppThemeProvider>,
  );
  return onClose;
}

function renameTo(name: string) {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
}

/**
 * The region dialog goes through the form layer (ADR-0076): it sends the
 * fields that changed and nothing else, and a refused save stays open with
 * its reason — on the field it names, or as the form's own error.
 */
describe('the edit region dialog', () => {
  it('sends a rename alone, without the parent or the colour it did not touch', async () => {
    const onSave = vi.fn().mockResolvedValue({});
    const onClose = renderDialog(onSave);

    renameTo('Iberian Peninsula');

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith({ name: 'Iberian Peninsula' });
  });

  it('offers no save until a field changed', () => {
    renderDialog(vi.fn());

    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows a refusal that names the name under the Name field, and stays open', async () => {
    const onSave = vi.fn().mockRejectedValue(
      new ApiError('Validation error — name: Too big', 400, 'Validation error', undefined, [{ path: 'name', message: 'Too big' }]),
    );
    const onClose = renderDialog(onSave);

    renameTo('x'.repeat(300));

    expect(await screen.findByText('Too big')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByDisplayValue('x'.repeat(300))).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows a refusal that names no field as the form error', async () => {
    const onSave = vi.fn().mockRejectedValue(new ApiError('Region 2 not found', 404, 'Region 2 not found', undefined));
    const onClose = renderDialog(onSave);

    renameTo('Iberian Peninsula');

    expect(await screen.findByRole('alert')).toHaveTextContent('Region 2 not found');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes a region with an end, saying first what follows, behind a button that says so (#2891)', async () => {
    const onSave = vi.fn().mockResolvedValue({});
    const onClose = renderDialog(onSave);

    pick(1, 'Month', 'January');
    pick(1, 'Day', '1');
    fireEvent.change(screen.getByLabelText('Until year'), { target: { value: '2024' } });

    expect(screen.getByText('Saving closes Iberia.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close Iberia' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith({ period: { from: null, until: { year: 2024, month: 1, day: 1 } } });
  });

  it('dates a beginning with a plain Save, and waits for the year of a month picked alone', () => {
    renderDialog(vi.fn());

    pick(0, 'Month', 'July');
    expect(screen.getByText('A month or a day needs a year.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('From year'), { target: { value: '2011' } });
    expect(screen.queryByText('Saving closes Iberia.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('says why a closed region is closed, and opens it again when its end is emptied', async () => {
    const onSave = vi.fn().mockResolvedValue({});
    renderDialog(onSave, artsakh);

    expect(screen.getByText(/^Closed on .*2024\. It was replaced as an entity, by a change of country or power\. Recorded on /))
      .toBeInTheDocument();
    expect(screen.getByText('Empty the end to open it again.')).toBeInTheDocument();
    pick(1, 'Month', 'Any month');
    fireEvent.change(screen.getByLabelText('Until year'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledWith({
      period: { from: { year: 1991, month: null, day: null }, until: null },
    }));
  });
});

/** Pick `option` in the `label` list of the period's `row`th end: 0 the beginning, 1 the end. */
function pick(row: number, label: string, option: string) {
  fireEvent.mouseDown(screen.getAllByRole('combobox', { name: label })[row]);
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}
