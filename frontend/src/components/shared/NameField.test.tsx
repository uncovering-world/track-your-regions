import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NameField } from './NameField';

function Form({ articleName }: { articleName: string | null }) {
  const [name, setName] = useState('Three-year Slope');
  return (
    <NameField
      field={{ value: name, onChange: event => setName(event.target.value), error: false, helperText: undefined }}
      articleName={articleName}
      onPick={setName}
    />
  );
}

describe('NameField', () => {
  it("offers the title of the place's English article, and goes on from the field it filled", () => {
    render(<Form articleName="Sannenzaka" />);
    expect(screen.getByText('Sannenzaka').tagName).toBe('STRONG');
    fireEvent.click(screen.getByRole('button', { name: 'Use this name' }));

    expect(screen.getByLabelText(/^Name/)).toHaveValue('Sannenzaka');
    expect(screen.getByLabelText(/^Name/)).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Use this name' })).toBeNull();
  });

  it('offers nothing where the place has that name or no English article', () => {
    render(<><Form articleName="Three-Year Slope" /><Form articleName={null} /></>);
    expect(screen.queryByRole('button', { name: 'Use this name' })).toBeNull();
  });
});
