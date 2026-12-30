import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type Terms, TermsSpool } from './labelsRing.js';

let dir = '';
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = '';
});

async function readAll(spool: TermsSpool): Promise<Terms[]> {
  const read: Terms[] = [];
  for await (const terms of spool.read()) read.push(terms);
  return read;
}

describe('the terms spool (#2077)', () => {
  it('reads back nothing where a build kept every entity it read and spooled no terms', async () => {
    dir = await mkdtemp(join(tmpdir(), 'terms-spool-'));
    const spool = new TermsSpool(join(dir, 'cut.terms.gz'));
    await spool.open();
    expect(await readAll(spool)).toEqual([]);
  });

  it('reads back what was spooled, member after member', async () => {
    dir = await mkdtemp(join(tmpdir(), 'terms-spool-'));
    const spool = new TermsSpool(join(dir, 'cut.terms.gz'));
    await spool.open();
    await spool.write({ id: 'Q762', terms: { fr: ['Léonard de Vinci', null] } });
    await spool.write({ id: 'Q311243', terms: { de: ['Der Wanderer über dem Nebelmeer', null] } });
    expect((await readAll(spool)).map(terms => terms.id)).toEqual(['Q762', 'Q311243']);
  });

  it('reads a label that holds a line or a paragraph separator', async () => {
    dir = await mkdtemp(join(tmpdir(), 'terms-spool-'));
    const spool = new TermsSpool(join(dir, 'cut.terms.gz'));
    await spool.open();
    const terms: Terms[] = [
      { id: 'Q939850010', terms: { nl: ['wetenschappelijk\u2028artikel', 'gepubliceerd\u2029in 2005'] } },
      { id: 'Q762', terms: { fr: ['Léonard de Vinci', null] } },
    ];
    for (const one of terms) await spool.write(one);
    expect(await readAll(spool)).toEqual(terms);
  });
});
