import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ChunkBoundary } from '../components/shared/ChunkBoundary';
import { codeAhead } from './codeAhead';

const Hello = () => <p>Hello</p>;

function show(code: ReturnType<typeof codeAhead<{ Hello: typeof Hello }>>, needed: boolean) {
  const Screen = ({ needed: asks }: { needed: boolean }) => {
    const here = code.use(asks);
    return here ? <here.Hello /> : <p>waits</p>;
  };
  const { rerender } = render(<ChunkBoundary><Screen needed={needed} /></ChunkBoundary>);
  return (now: boolean) => rerender(<ChunkBoundary><Screen needed={now} /></ChunkBoundary>);
}

it('is fetched once, when a screen needs it, and is there at once for the next', async () => {
  const load = vi.fn(() => Promise.resolve({ Hello }));
  const code = codeAhead(load);
  const need = show(code, false);
  expect(load).not.toHaveBeenCalled();
  need(true);
  expect(await screen.findByText('Hello')).toBeInTheDocument();
  show(code, true);
  expect(screen.getAllByText('Hello')).toHaveLength(2);
  expect(load).toHaveBeenCalledTimes(1);
});

it('is on its way before it is needed, and a failure then is asked again by whoever needs it', async () => {
  const load = vi.fn(() => Promise.resolve({ Hello })).mockRejectedValueOnce(new Error('gone'));
  const code = codeAhead(load);
  code.ask();
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  show(code, true);
  expect(await screen.findByText('Hello')).toBeInTheDocument();
  expect(load).toHaveBeenCalledTimes(2);
});

it('says so where it could not be fetched', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  show(codeAhead(() => Promise.reject<{ Hello: typeof Hello }>(new Error('gone'))), true);
  expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
});
