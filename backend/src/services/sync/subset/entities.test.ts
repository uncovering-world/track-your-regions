import { expect, it, vi } from 'vitest';
import { pool } from '../../../db/index.js';
import { entitiesOf } from './entities.js';

vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn() } }));

it('answers the entities in the order asked, whatever order the rows come in', async () => {
  const row = (id: string) => ({ id, sitelink_count: 1, entity: { claims: {}, sitelinks: {} } });
  vi.mocked(pool.query).mockResolvedValue({ rows: [row('Q3'), row('Q1'), row('Q2')] } as never);
  expect([...(await entitiesOf(['Q2', 'Q9', 'Q1', 'Q3', 'Q1'])).keys()]).toEqual(['Q2', 'Q1', 'Q3']);
});
