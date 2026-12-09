/**
 * A group suggestion's sources are what the model wrote, from the pages a web
 * search read when it searched, so each goes through `safeHref` before it
 * becomes a link: a value it refuses is shown as text and links nowhere.
 */

import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { RegionMember } from '@/api/regions';
import { AIDivisionList } from './AIDivisionList';
import type { RegionSuggestion } from './aiAssistTypes';

const TATARSTAN: RegionMember = {
  id: 7, memberRowId: 7, name: 'Tatarstan', hasChildren: true, memberType: 'division', isSubregion: false,
  path: 'Europe > Russia > Tatarstan',
};

const GROUPS = [{ name: 'Volga Region', members: [] }, { name: 'Siberia', members: [] }];

const WIKIVOYAGE = 'https://en.wikivoyage.org/wiki/Volga_Region';
const SCRIPT = 'javascript:alert(document.cookie)';

function renderSources(sources: string[]) {
  const suggestion: RegionSuggestion = {
    division: TATARSTAN,
    suggestion: {
      suggestedGroup: 'Volga Region', confidence: 'high', shouldSplit: false,
      reasoning: 'Kazan is on the Volga.', sources,
    },
    loading: false,
    error: null,
  };
  return render(
    <AIDivisionList
      allDivisions={[TATARSTAN]}
      subdivisionGroups={GROUPS}
      groupNames={GROUPS.map(g => g.name)}
      suggestions={new Map([[7, suggestion]])}
      getDivisionGroup={() => null}
      quotaError={null}
      onAskAI={vi.fn()}
      onAssignToGroup={vi.fn()}
    />,
  );
}

describe('a suggestion\'s sources', () => {
  it('link an http(s) page the model named', () => {
    const { container } = renderSources([WIKIVOYAGE]);
    const link = container.querySelector(`a[href="${WIKIVOYAGE}"]`);
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('show a value safeHref refuses as text, linked nowhere', () => {
    const { container, getByText } = renderSources([SCRIPT, 'not a url']);
    expect(getByText(SCRIPT)).toBeTruthy();
    expect(getByText('not a url')).toBeTruthy();
    expect(container.querySelector('a[href]')).toBeNull();
  });
});
