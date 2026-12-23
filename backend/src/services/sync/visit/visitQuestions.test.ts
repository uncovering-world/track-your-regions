import { describe, expect, it, vi } from 'vitest';
import { LIFE_SOURCE_IDS } from '@tyr/shared/commemorates';
import type { OsmObject } from '../osm/types.js';
import type { SparqlBinding } from '../wikidataUtils.js';
import { OSM_BATCH, type OsmDoor } from '../osm/readOsmObjects.js';
import type { SyncProgress } from '../types.js';
import {
  ASKING_SOURCES, mapOfWhatAnswered, NOT_A_VISIT, READ_AS_GROUP, visitQuestionsOf, visitReadsLayer, VISIT_QUESTION_SURE, type OfferedPlace,
  type VisitQuestionDoors,
} from './visitQuestions.js';
import { AISpendingLimitReached } from '../../ai/spendingLimit.js';
import { countingLiveRequests, LiveRequestsSpent, spendLiveRequest } from '../../liveRequests.js';

/**
 * Which offered places a run asks a curator about (#1770), on places the
 * survey of 2026-10-21 read: Eboracum (Roman York) and the Venus of Tan-Tan,
 * which nothing vouches for and Jev reads as not a place and an object; the
 * Roman Baths, which a guide and a heritage listing vouch for; Cloud Gate,
 * which a guide vouches for and its photographs decide; and Saqqara, which
 * the sources miss and Jev reads as a site.
 */

const place = (qid: string, name: string, extra: Partial<OfferedPlace> = {}): OfferedPlace => ({
  membershipId: Number(qid.slice(1)), experienceId: Number(qid.slice(1)), qid, name, lat: 41.88, lon: -87.62,
  asked: { name, countries: [], kinds: ['Archaeology'], map: null, article: null, question: 'q' }, stored: null, ...extra,
});

const EBORACUM = place('Q958954', 'Eboracum');
const VENUS = place('Q856764', 'Venus of Tan-Tan');
const BATHS = place('Q2540426', 'Roman Baths');
const CLOUD_GATE = place('Q1093044', 'Cloud Gate');
const SAQQARA = place('Q35102', 'Saqqara');

const entity = (qid: string) => ({ value: `http://www.wikidata.org/entity/${qid}` });

function doors(readings: Record<string, { reading: 'visit' | 'gone' | 'nothing' | 'not-a-place' | 'object' | 'group'; confidence: number }>) {
  const facts: SparqlBinding[] = [
    { e: entity('Q2540426'), formal: { value: 'Q1' } },
    { e: entity('Q1093044'), category: { value: 'Cloud Gate' } },
  ];
  return {
    sparql: vi.fn(async () => facts),
    guide: vi.fn(async () => new Set(['Q2540426', 'Q1093044'])),
    osm: vi.fn(async (qids: string[]) => new Map<string, OsmObject[]>(qids.map((qid) => [qid, []]))),
    photos: vi.fn(async (_question: string) => [{ near: { value: '0' }, files: { value: '6' } }]),
    read: vi.fn(async (asked: OfferedPlace) => readings[asked.qid] ?? null),
  } satisfies VisitQuestionDoors;
}

describe('the places a run asks a curator about (#1770)', () => {
  it('asks where few witnesses vouch and Jev reads nothing to visit, and nowhere else', async () => {
    const open = doors({
      Q958954: { reading: 'not-a-place', confidence: 0.9 },
      Q856764: { reading: 'object', confidence: 0.96 },
      Q1093044: { reading: 'visit', confidence: 0.98 },
      Q35102: { reading: 'visit', confidence: 0.95 },
    });

    const { short, questions } = await visitQuestionsOf([EBORACUM, VENUS, BATHS, CLOUD_GATE, SAQQARA], open);

    expect(short).toBe(4);
    expect(questions.map((q) => [q.place.name, q.reading.reading, q.witnesses])).toEqual([
      ['Eboracum', 'not-a-place', []],
      ['Venus of Tan-Tan', 'object', []],
    ]);
    // Two witnesses vouch for the Roman Baths: Jev is not asked.
    expect(open.read.mock.calls.map(([asked]) => asked.qid)).not.toContain('Q2540426');
  });

  it('offers no refusal to a place Jev reads as a group, however sure, where one not a place is asked (#3308)', async () => {
    const catacombs = place('Q741051', 'Catacombs of Rome');
    const open = doors({
      Q741051: { reading: 'group', confidence: 1 },
      Q958954: { reading: 'not-a-place', confidence: 0.9 },
    });

    const { short, questions } = await visitQuestionsOf([catacombs, EBORACUM], open);

    expect(short).toBe(2);
    expect(questions.map((q) => [q.place.name, q.reading.reading])).toEqual([['Eboracum', 'not-a-place']]);
    expect(NOT_A_VISIT.has(READ_AS_GROUP)).toBe(false);
    expect(NOT_A_VISIT.has('not-a-place')).toBe(true);
  });

  it('reads the map only for the places still short, and the photographs only where they decide', async () => {
    const open = doors({});

    await visitQuestionsOf([EBORACUM, BATHS, CLOUD_GATE], open);

    expect(open.osm).toHaveBeenCalledWith(['Q958954', 'Q1093044']);
    // Cloud Gate has one witness and a category: its photographs decide. Eboracum has none to decide.
    expect(open.photos).toHaveBeenCalledTimes(1);
    expect(String(open.photos.mock.calls[0][0])).toContain('Cloud Gate');
  });

  it('leaves a place unread whose photographs decide and were not asked for, and asks about the others', async () => {
    const open = doors({ Q958954: { reading: 'not-a-place', confidence: 0.9 }, Q1093044: { reading: 'nothing', confidence: 0.98 } });
    open.photos.mockRejectedValue(new Error('not read', { cause: new LiveRequestsSpent(50) }));

    const { short, unread, questions } = await visitQuestionsOf([EBORACUM, CLOUD_GATE], open);

    expect([short, unread]).toEqual([1, 1]);
    expect(questions.map((question) => question.place.name)).toEqual(['Eboracum']);
    expect(open.read).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['four counted, and one request for their leads', 0, 4],
    ['two counted, as the forty-one short already need three requests', 41, 2],
  ])('leaves the leads the requests they take, so that what is counted is asked about: %s', async (_which, already, counted) => {
    const named = (n: number, of: string) => place(`Q${n}`, `${of} ${n}`, {
      asked: { ...EBORACUM.asked, article: `https://en.wikipedia.org/wiki/${of}_${n}` },
    });
    const deciding = Array.from({ length: 30 }, (_, i) => named(9100 + i, 'Chapel'));
    const short = Array.from({ length: already }, (_, i) => named(9200 + i, 'Ruin'));
    const open = doors(Object.fromEntries([...deciding, ...short].map(({ qid }) => [qid, { reading: 'nothing', confidence: 0.98 }])));
    open.guide.mockResolvedValue(new Set(deciding.map(({ qid }) => qid)));
    open.sparql.mockResolvedValue(deciding.map(({ qid, name }) => ({ e: entity(qid), category: { value: name } })));
    open.photos.mockImplementation(async () => {
      spendLiveRequest('https://commons.wikimedia.org/w/api.php');
      return [{ near: { value: '0' }, files: { value: '6' } }];
    });
    const leads = vi.fn(async (urls: readonly (string | null)[]) => {
      for (let n = 0; n < urls.length; n += 20) spendLiveRequest('https://en.wikipedia.org/w/api.php');
      return new Map(urls.map(url => [url, 'A lead.']));
    });

    const { unread, questions } = await countingLiveRequests(() => visitQuestionsOf([...deciding, ...short], { ...open, leads }), 5);

    expect(questions).toHaveLength(counted + already);
    expect(unread).toBe(30 - counted);
  });

  it('leaves a place the map did not answer for unread: neither read by Jev nor asked', async () => {
    const open = doors({ Q958954: { reading: 'not-a-place', confidence: 0.9 }, Q856764: { reading: 'object', confidence: 0.96 } });
    // The mirror dropped the batch holding Eboracum: its map witness is not known.
    open.osm = vi.fn(async (qids: string[]) => new Map<string, OsmObject[]>(
      qids.filter((qid) => qid !== 'Q958954').map((qid) => [qid, []]),
    ));

    const { short, unread, questions } = await visitQuestionsOf([EBORACUM, VENUS], open);

    expect([short, unread]).toEqual([1, 1]);
    expect(questions.map((q) => q.place.name)).toEqual(['Venus of Tan-Tan']);
    expect(open.read.mock.calls.map(([asked]) => asked.qid)).toEqual(['Q856764']);
  });

  it('reads every lead at once and gives each its own; a place whose lead was not read is not read', async () => {
    const open = doors({ Q958954: { reading: 'not-a-place', confidence: 0.9 }, Q856764: { reading: 'object', confidence: 0.96 } });
    const venus = { ...VENUS, asked: { ...VENUS.asked, article: 'https://en.wikipedia.org/wiki/Venus_of_Tan-Tan' } };
    const eboracum = { ...EBORACUM, asked: { ...EBORACUM.asked, article: 'https://en.wikipedia.org/wiki/Eboracum' } };
    // Wikipedia answered for the Venus and not for Eboracum.
    const leads = vi.fn(async () => new Map([[venus.asked.article, 'A stone found in Morocco.']]));

    const { unread, questions } = await visitQuestionsOf([eboracum, venus], { ...open, leads });

    expect(leads).toHaveBeenCalledTimes(1);
    expect(unread).toBe(1);
    expect(questions.map((q) => q.place.name)).toEqual(['Venus of Tan-Tan']);
    expect(open.read.mock.calls).toEqual([[venus, 'A stone found in Morocco.']]);
  });

  it('asks a place Jev reads as gone for its end, as its own question (#3085)', async () => {
    // The Statue of Francisco Franco in Melilla, removed in 2021, read gone at 0.95 on 2026-12-16.
    const franco = place('Q47538757', 'Statue of Francisco Franco');
    const open = doors({
      Q47538757: { reading: 'gone', confidence: 0.94 },
      Q856764: { reading: 'object', confidence: 0.96 },
      Q958954: { reading: 'gone', confidence: VISIT_QUESTION_SURE - 0.01 },
    });

    const { questions } = await visitQuestionsOf([franco, VENUS, EBORACUM], open);

    expect(questions.map((q) => [q.place.name, q.reading.reading])).toEqual([
      ['Statue of Francisco Franco', 'gone'],
      ['Venus of Tan-Tan', 'object'],
    ]);
  });

  it('asks nothing where Jev is not sure enough', async () => {
    const open = doors({ Q958954: { reading: 'nothing', confidence: VISIT_QUESTION_SURE - 0.01 } });

    expect((await visitQuestionsOf([EBORACUM], open)).questions).toEqual([]);
  });

  it('reuses the reading a place already has, and pays for none', async () => {
    const open = doors({});
    const stored = { ...EBORACUM, stored: { reading: 'not-a-place' as const, confidence: 0.9 } };

    const { questions } = await visitQuestionsOf([stored], open);

    expect(questions).toHaveLength(1);
    expect(open.read).not.toHaveBeenCalled();
  });

  it('stops asking Jev at the AI spending limit, and leaves the places not read for the next run (#2955)', async () => {
    const open = doors({ Q856764: { reading: 'object', confidence: 0.96 } });
    const refusal = new AISpendingLimitReached('day');
    open.read.mockImplementation(async (asked: OfferedPlace) => {
      if (asked.qid === 'Q856764') return { reading: 'object', confidence: 0.96 };
      throw refusal;
    });
    const stored = { ...EBORACUM, stored: { reading: 'not-a-place' as const, confidence: 0.9 } };

    const result = await visitQuestionsOf([stored, VENUS, CLOUD_GATE, SAQQARA], open);

    // Eboracum's reading was stored and the Venus was read before the refusal:
    // both are asked. Cloud Gate and Saqqara were refused, so they are unread.
    expect(result.questions.map((q) => q.place.name)).toEqual(['Eboracum', 'Venus of Tan-Tan']);
    expect(result).toMatchObject({ short: 2, unread: 0, limited: { notRead: 2, period: 'day' } });
  });

  it('lets any other failure of a read through', async () => {
    const open = doors({});
    open.read.mockRejectedValue(new Error('Jev answered 500'));

    await expect(visitQuestionsOf([VENUS], open)).rejects.toThrow('Jev answered 500');
  });
});

describe('the map, a batch at a time (#1770)', () => {
  it('leaves out the places of a batch the mirror did not answer, and keeps the rest', async () => {
    const qids = Array.from({ length: OSM_BATCH + 1 }, (_, i) => `Q${i + 1}`);
    const door: OsmDoor = {
      name: 'qlever',
      question: (batch) => batch.join(' '),
      digsQuestions: () => [],
      // The second batch, the last item alone, times out on the mirror.
      send: vi.fn(async (query: string) => {
        if (query === qids[OSM_BATCH]) throw new Error('This operation was aborted');
        return [];
      }),
    };

    const read = await mapOfWhatAnswered(door, qids, { cancel: false, statusMessage: '' } as SyncProgress);

    expect(read.size).toBe(OSM_BATCH);
    expect(read.has(qids[OSM_BATCH])).toBe(false);
    expect(read.get('Q1')).toEqual([]);
  });

  it('leaves the rest of the map for the next run once the mirror drops two batches in a row', async () => {
    const qids = Array.from({ length: OSM_BATCH * 4 }, (_, i) => `Q${i + 1}`);
    const send = vi.fn(async (query: string) => {
      if (query !== qids.slice(0, OSM_BATCH).join(' ')) throw new Error('This operation was aborted');
      return [];
    });
    const door: OsmDoor = { name: 'qlever', question: (batch) => batch.join(' '), digsQuestions: () => [], send };

    const read = await mapOfWhatAnswered(door, qids, { cancel: false, statusMessage: '' } as SyncProgress);

    expect(read.size).toBe(OSM_BATCH);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('ends the read on a Cancel rather than counting it as a dropped batch', async () => {
    const progress = { cancel: false, statusMessage: '' } as SyncProgress;
    const door: OsmDoor = {
      name: 'qlever', question: (batch) => batch.join(' '), digsQuestions: () => [],
      send: vi.fn(async () => { progress.cancel = true; throw new Error('Sync cancelled'); }),
    };

    await expect(mapOfWhatAnswered(door, ['Q1'], progress)).rejects.toThrow('Sync cancelled');
  });
});

describe('visitReadsLayer (ADR-0134)', () => {
  const fresh = async () => true;
  const none = async () => false;

  it('reads the layer while a fresh one is in place and the variable is unset, and the mirror otherwise', async () => {
    expect(await visitReadsLayer(undefined, fresh)).toBe(true);
    expect(await visitReadsLayer('', none)).toBe(false);
  });

  it('keeps the door an operator named: the layer for local, the mirror for either live door', async () => {
    expect(await visitReadsLayer('local', none)).toBe(true);
    expect(await visitReadsLayer('qlever', fresh)).toBe(false);
    expect(await visitReadsLayer('overpass', fresh)).toBe(false);
  });
});

describe('the runs that ask', () => {
  it('leave out every source of famous people\'s places, where nothing may be left to see (ADR-0293 decision 8)', () => {
    expect(LIFE_SOURCE_IDS.filter(id => ASKING_SOURCES.has(id))).toEqual([]);
  });
});
