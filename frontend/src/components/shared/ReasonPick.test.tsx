/**
 * A reason chosen on the review page writes nothing (#2673): the pick only
 * chooses, and the button that names the act records it.
 */

import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AnswerChoice, ReasonedButton, ReasonPick, saveLabel, type PickedReason } from './ReasonPick';

const REFUSAL = ['not-worth-a-visit', 'gone', 'other'] as const;
type Refusal = (typeof REFUSAL)[number];

function pickLine(name: string) {
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name }));
}

describe('ReasonedButton', () => {
  function renderAct(props: { disabled?: boolean; heading?: string } = {}) {
    const onRecord = vi.fn();
    render(<ReasonedButton label="Turn away" reasons={REFUSAL} color="warning" onRecord={onRecord} {...props} />);
    return onRecord;
  }

  it('opens the list before a reason is picked, and records nothing', () => {
    const onRecord = renderAct();
    const button = screen.getByRole('button', { name: 'Turn away' });
    expect(button.getAttribute('aria-haspopup')).toBe('menu');

    fireEvent.click(button);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('becomes the button that records the act with the reason picked, and only that button records', () => {
    const onRecord = renderAct();
    fireEvent.click(screen.getByRole('button', { name: 'Turn away' }));
    pickLine('Gone or not built');
    expect(onRecord).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Turn away: gone or not built' }));
    expect(onRecord).toHaveBeenCalledWith('gone', undefined);
  });

  it('picks another reason from its ▾, which again records nothing', () => {
    const onRecord = renderAct();
    fireEvent.click(screen.getByRole('button', { name: 'Turn away' }));
    pickLine('Gone or not built');
    fireEvent.click(screen.getByRole('button', { name: 'Change the reason (Turn away)' }));
    pickLine('Nothing to see');
    expect(onRecord).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Turn away: nothing to see' }));
    expect(onRecord).toHaveBeenCalledWith('not-worth-a-visit', undefined);
  });

  it('takes the words under Other as a choice, and records them with the act', async () => {
    const onRecord = renderAct();
    fireEvent.click(screen.getByRole('button', { name: 'Turn away' }));
    pickLine('Other…');
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('A few words'), { target: { value: ' a contested crossing ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(onRecord).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Turn away: another reason' }));
    expect(onRecord).toHaveBeenCalledWith('other', 'a contested crossing');
  });

  it('takes Other with no words, since the words are optional, and nothing when they are cancelled', async () => {
    const onRecord = renderAct();
    fireEvent.click(screen.getByRole('button', { name: 'Turn away' }));
    pickLine('Other…');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Turn away: another reason' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Turn away' }));
    pickLine('Other…');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Turn away: another reason' }));
    expect(onRecord).toHaveBeenCalledWith('other', undefined);
  });

  it('takes the words on Enter, but not on the Enter an IME confirms its conversion with', async () => {
    const onRecord = renderAct();
    fireEvent.click(screen.getByRole('button', { name: 'Turn away' }));
    pickLine('Other…');
    const field = within(screen.getByRole('dialog')).getByLabelText('A few words');
    fireEvent.change(field, { target: { value: '国境' } });
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    // Safari: the composition has ended, and the confirming keydown carries keyCode 229.
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(field, { key: 'Enter' });

    fireEvent.click(await screen.findByRole('button', { name: 'Turn away: another reason' }));
    expect(onRecord).toHaveBeenCalledWith('other', '国境');
  });

  it('says what the reasons are about where its label does not', () => {
    renderAct({ heading: 'Why the arrivals are turned away' });
    fireEvent.click(screen.getByRole('button', { name: 'Turn away' }));
    expect(within(screen.getByRole('menu')).getByText('Why the arrivals are turned away')).toBeInTheDocument();
  });

  it('opens nothing while disabled', () => {
    const onRecord = renderAct({ disabled: true });
    const button = screen.getByRole('button', { name: 'Turn away' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onRecord).not.toHaveBeenCalled();
  });
});

describe('ReasonPick', () => {
  function Field({ onChange }: { onChange: (picked: PickedReason<Refusal>) => void }) {
    const [value, setValue] = useState<PickedReason<Refusal> | null>(null);
    return (
      <ReasonPick label="How do you know?" reasons={REFUSAL} value={value}
        onChange={(picked) => { setValue(picked); onChange(picked); }} />
    );
  }
  const field = () => screen.getByRole('combobox', { name: 'How do you know?' });
  const pickOption = (name: string) => {
    fireEvent.mouseDown(field());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name }));
  };

  it('is a pop-up list of the reasons, Other last, and hands the pick to the card', () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);
    fireEvent.mouseDown(field());
    const lines = within(screen.getByRole('listbox')).getAllByRole('option').map(line => line.textContent);
    expect(lines).toEqual(['Nothing to see', 'Gone or not built', 'Other…']);
    fireEvent.click(screen.getByRole('option', { name: 'Gone or not built' }));

    expect(onChange).toHaveBeenCalledWith({ reasonCode: 'gone' });
    expect(field()).toHaveTextContent('Gone or not built');
  });

  it('asks the words under Other first, and shows them', async () => {
    render(<Field onChange={vi.fn()} />);
    pickOption('Other…');
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('A few words'), { target: { value: 'the guard said so' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(field()).toHaveTextContent('Other: the guard said so');
  });

  it('asks the words again when Other is picked a second time', async () => {
    render(<Field onChange={vi.fn()} />);
    pickOption('Other…');
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('A few words'), { target: { value: 'the guard said so' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    pickOption('Other…');
    expect(within(await screen.findByRole('dialog')).getByLabelText('A few words')).toBeInTheDocument();
  });

  it('keeps the reason picked before where the words are cancelled', async () => {
    render(<Field onChange={vi.fn()} />);
    pickOption('Nothing to see');
    pickOption('Other…');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(field()).toHaveTextContent('Nothing to see');
  });
});

describe('AnswerChoice and saveLabel', () => {
  it('chooses an answer without recording it, marks it pressed, and the label says what the button will record', () => {
    function Choice({ onChange }: { onChange: (a: string) => void }) {
      const [value, setValue] = useState<'yes' | 'no' | ''>('');
      return (
        <AnswerChoice label="Is it closed?" value={value} onChange={(a) => { setValue(a); onChange(a); }}
          answers={[{ value: 'yes', label: 'Yes, closed' }, { value: 'no', label: 'No, it is open' }]} />
      );
    }
    const onChange = vi.fn();
    render(<Choice onChange={onChange} />);
    expect(screen.getByRole('group', { name: 'Is it closed?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, closed' }));
    expect(onChange).toHaveBeenCalledWith('yes');
    expect(screen.getByRole('button', { name: 'Yes, closed' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'No, it is open' })).toHaveAttribute('aria-pressed', 'false');

    expect(saveLabel('')).toBe('Save');
    expect(saveLabel('closed until 2027')).toBe('Save: closed until 2027');
  });
});
