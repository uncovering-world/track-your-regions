import { describe, expect, it, vi } from 'vitest';

import { RobotsRefusal } from '../robots/robotsSignals.js';
import { WaitBudget } from './sourceRetry.js';
import { countingLiveRequests } from '../liveRequests.js';
import { fetchPlainLeads, LEAD_CHARS, LEADS_AT_ONCE } from './plainLeads.js';

const answering = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})) as unknown as typeof fetch;
const options = (fetchImpl: typeof fetch) => ({ userAgent: 'test', fetchImpl });

describe('the leads of articles in plain words (#3365)', () => {
  it('answers each title asked with its lead, cut, and the revision it was read from', async () => {
    const fetchImpl = answering({ query: {
      redirects: [{ from: 'Embarcadero Fountain', to: 'Vaillancourt Fountain' }],
      pages: [
        { title: 'Vaillancourt Fountain', extract: `  ${'x'.repeat(2000)}`, revisions: [{ revid: 1300000001 }] },
        { title: 'Marx-Engels-Forum', extract: '', revisions: [{ revid: 1300000002 }] },
        { title: 'No such article', missing: true },
      ],
    } });
    const leads = await fetchPlainLeads(['Embarcadero Fountain', 'Marx-Engels-Forum', 'No such article'], options(fetchImpl), new WaitBudget(0));
    expect(leads.get('Embarcadero Fountain')).toEqual({ text: 'x'.repeat(LEAD_CHARS), revid: 1300000001 });
    // An article with no lead and a title with no article hold none, which is an answer.
    expect([leads.get('Marx-Engels-Forum'), leads.get('No such article')]).toEqual([null, null]);
    expect([leads.failed.size, leads.refused.size]).toEqual([0, 0]);
    const asked = decodeURIComponent(String((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body));
    expect(asked).toContain('prop=extracts|revisions');
    expect(asked).toContain('rvprop=ids');
  });

  it('names a title it could not read as failed, and one the host refuses to a model as refused', async () => {
    const down = await fetchPlainLeads(['Lincoln Memorial'], options(answering({}, 500)), new WaitBudget(0));
    expect([down.has('Lincoln Memorial'), [...down.failed]]).toEqual([false, ['Lincoln Memorial']]);
    const cut = await fetchPlainLeads(['Lincoln Memorial'], options(answering({ continue: { excontinue: '1' }, query: { pages: [{ title: 'Lincoln Memorial', extract: 'A memorial.' }] } })), new WaitBudget(0));
    expect([cut.has('Lincoln Memorial'), [...cut.failed]]).toEqual([false, ['Lincoln Memorial']]);
    const refusing = vi.fn(async () => { throw new RobotsRefusal('en.wikipedia.org', 'ai-input=no'); }) as unknown as typeof fetch;
    const refused = await fetchPlainLeads(['Lincoln Memorial'], options(refusing), new WaitBudget(0));
    expect([[...refused.failed], [...refused.refused]]).toEqual([[], ['Lincoln Memorial']]);
  });

  it('stops where the run has spent its share of requests, and names what is left as failed', async () => {
    const fetchImpl = answering({ query: { pages: [] } });
    const titles = Array.from({ length: LEADS_AT_ONCE + 1 }, (_, n) => `Memorial ${n}`);
    const leads = await countingLiveRequests(() => fetchPlainLeads(titles, options(fetchImpl), new WaitBudget(0)), 0);
    expect([leads.failed.size, vi.mocked(fetchImpl).mock.calls.length]).toEqual([titles.length, 0]);
  });

  it('passes a Cancel on rather than calling the articles unread', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('aborted'); }) as unknown as typeof fetch;
    await expect(fetchPlainLeads(['Lincoln Memorial'], { ...options(fetchImpl), isCancelled: () => true }, new WaitBudget(0))).rejects.toThrow();
  });
});
