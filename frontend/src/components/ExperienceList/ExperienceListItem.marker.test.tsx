/**
 * A famous person's marker in Map mode's list (ADR-0277): its row says that the
 * person is known worldwide. The plaque at Fordhook in London
 * (node/12853567920), near where Ada Lovelace lived.
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Experience } from '../../api/experiences';
import { HoverProvider } from '../../hooks/useHoverContext';
import { ExperienceListItem } from './ExperienceListItem';

const PLAQUE = {
  id: 90, name: 'Ada Lovelace plaque', subtitle: null, kind_id: 11, type: 'memorial', location_count: 1, kinds: [],
  has_parts: false, cast_group: false, image_url: null, image_credit: null, person_known_worldwide: true,
} as unknown as Experience;

describe("a famous person's marker in the list", () => {
  it('says on its row that the person is known worldwide', () => {
    render(
      <HoverProvider>
        <ExperienceListItem
          experience={PLAQUE}
          locations={[]}
          visitedStatus="not_visited"
          showCheckbox={false}
          isLoading={false}
          onHover={() => {}}
          onLeave={() => {}}
          onClick={() => {}}
          onTogglePlace={() => {}}
        />
      </HoverProvider>,
    );
    expect(screen.getByText('Person known worldwide')).toBeInTheDocument();
  });
});
