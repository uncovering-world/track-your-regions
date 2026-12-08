import { describe, expect, it } from 'vitest';
import { enrichWikidataIds } from '../wikidataEnricher.js';
import type { TreeNode } from '../types.js';

describe('enrichWikidataIds', () => {
  it("gives no item to a region on a section of its parent's page, whose title leads to the parent's (#2879)", () => {
    const tree: TreeNode = {
      name: 'Hunter', sourceUrl: 'https://en.wikivoyage.org/wiki/Hunter', children: [
        { name: 'Greater Newcastle', children: [] },
        { name: 'Port Stephens', sourceUrl: 'https://en.wikivoyage.org/wiki/Port_Stephens', children: [] },
      ],
    };
    enrichWikidataIds(tree, new Map([['Hunter', 'Q1'], ['Greater Newcastle', 'Q1'], ['Port Stephens', 'Q2']]));
    expect([tree.wikidataId, ...tree.children.map(child => child.wikidataId)]).toEqual(['Q1', undefined, 'Q2']);
  });
});
