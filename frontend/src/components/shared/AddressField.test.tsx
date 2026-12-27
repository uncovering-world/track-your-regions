import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/curation', () => ({ editExperience: vi.fn() }));

import { editExperience } from '../../api/curation';
import type { ExperienceDetail } from '../../api/experiences';
import { ApiError } from '../../api/fetchUtils';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AddressField } from './AddressField';

/** What the dialog's form does with the field has its test there (`CurationDialog.test.tsx`); here is the way back to the sources. */
const mockedEdit = vi.mocked(editExperience);
const PLACE = 22952;

function Field({ detail }: { detail: Pick<ExperienceDetail, 'address' | 'address_typed'> }) {
  const stored = detail.address?.text ?? '';
  const [value, setValue] = useState(stored);
  const answer = useReviewAnswer({ placeId: PLACE, waitsForQueue: false });
  return (
    <AddressField
      experienceId={PLACE} detail={detail} answer={answer} busy={answer.busy} dirty={value !== stored} onHandedBack={() => setValue(stored)}
      field={{ value, onChange: event => setValue(event.target.value), error: false, helperText: undefined }}
    />
  );
}

const open = (detail: Pick<ExperienceDetail, 'address' | 'address_typed'>) =>
  render(<QueryClientProvider client={new QueryClient()}><Field detail={detail} /></QueryClientProvider>);
const field = () => screen.getByLabelText('Address');
const handBack = () => screen.queryByRole('button', { name: 'Use the sources’ address' });

describe("handing a place's address back to its sources (ADR-0312, #1193)", () => {
  beforeEach(() => { mockedEdit.mockReset(); });

  it('is not offered on an address of theirs', () => {
    open({ address: { text: 'Akaki Khorava Street 9', from_map: true } });
    expect(handBack()).toBeNull();
  });

  it("is saved at once, over a line not saved yet, and keeps the focus on the field", async () => {
    mockedEdit.mockResolvedValue({ success: true, experienceId: PLACE, curatedFields: [] });
    open({ address: { text: 'c/o Freud' }, address_typed: true });
    expect(handBack()).toHaveAccessibleDescription('A curator wrote it, so no run changes it.');
    fireEvent.change(field(), { target: { value: 'Not saved' } });
    fireEvent.click(handBack()!);
    await waitFor(() => expect(field()).toHaveValue('c/o Freud'));
    expect(mockedEdit).toHaveBeenCalledWith(PLACE, { address: null });
    expect(field()).toHaveFocus();
  });

  it('is offered where a curator took the address away, and a refusal says why', async () => {
    mockedEdit.mockRejectedValue(new ApiError('Refused', 409, 'This place shows the address its sources give already. Nothing was saved.', undefined));
    open({ address_typed: true });
    expect(handBack()).toHaveAccessibleDescription('A curator took it away, so no run fills it in.');
    fireEvent.click(handBack()!);
    expect(await screen.findByRole('alert')).toHaveTextContent('This place shows the address its sources give already.');
  });
});
