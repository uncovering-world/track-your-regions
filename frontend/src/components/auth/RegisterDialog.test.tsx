/** The sign-up dialog tells a person where to read what is recorded about them, before they give it (#1177). */
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ register: vi.fn() }) }));

import { RegisterDialog } from './RegisterDialog';

it('links the privacy page in a tab of its own, so what is typed stays', () => {
  render(<RegisterDialog open onClose={vi.fn()} onSwitchToLogin={vi.fn()} />);
  const link = screen.getByRole('link', { name: 'privacy page' });
  expect(link).toHaveAttribute('href', '/privacy');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link.closest('p')).toHaveTextContent('The privacy page says what this site records about you.');
});
