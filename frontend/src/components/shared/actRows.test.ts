import { describe, expect, it } from 'vitest';
import { CURATION_REASON_WORDS } from '@tyr/shared/curationLog';
import { actRecord, actRows, actWhy, againstTheRule, curatorWords, type Act } from './actRows';

/** Acts as dev's curation log holds them (2026-11-17). */
const act = (action: Act['action'], details: Record<string, unknown> | null, kind_name: string | null = null, kind_id: number | null = null): Act =>
  ({ action, details, kind_id, kind_name });

describe('an act of the curation log as rows of an audit table (#956)', () => {
  it("lays an edit out as its fact before and after, and the run's proposal it turned down", () => {
    const rows = actRows(act('edited', {
      'subjects.commemorates': { old: null, new: { via: 'curator', subjects: [{ item: 'Q814235', label: 'German campaign of 1813' }] } },
      heldSettled: [{ field: 'subjects.commemorates', answer: 'refused', proposed: { via: 'memorials-category', subjects: [{ item: 'Q361', label: 'World War I' }] } }],
    }));
    expect(rows[0]).toMatchObject({ before: '(empty)', after: 'German campaign of 1813' });
    expect(rows[1].note).toBe("Turned down the run's: World War I");
    expect(rows.every((row) => row.fact)).toBe(true);
  });

  it('says an address was handed back to its sources (ADR-0312)', () => {
    expect(actRows(act('edited', { address: { old: 'Berggasse 1', new: 'Berggasse 19', handedBack: true } }))).toEqual([
      { fact: 'Address', before: 'Berggasse 1', after: 'Berggasse 19' },
      { fact: null, note: 'Address handed back to its sources' },
    ]);
  });

  it('says of an edit that it took an earlier one back, and that the sources had moved (#958)', () => {
    const name = { old: 'Bulguksa Temple', new: 'Bulguk-sa', pinned: { before: true, after: false } };
    expect(actRows(act('edited', { name, restores: { logId: 7 } }))).toEqual([
      { fact: 'Name', before: 'Bulguksa Temple', after: 'Bulguk-sa' }, { fact: null, note: 'An earlier edit taken back' },
    ]);
    expect(actRows(act('edited', { name, restores: { logId: 7, sources: true } }))[1].note)
      .toBe('An earlier edit taken back. The sources had changed, and give this value now');
  });

  it('writes a corrected World Heritage fact in words, as the History line does (#2648)', () => {
    const [criteria, stays] = actRows(act('edited', {
      'heritage.criteria': { old: ['(i)', '(ii)', '(iii)'], new: ['(i)', '(ii)', '(iii)', '(vi)'] },
      'heritage.danger': { old: [], new: [{ from: { year: 2004, month: null, day: null }, ended: true, until: { year: 2006, month: null, day: null } }] },
    }));
    expect(criteria.after).toMatch(/Tied to events or ideas$/);
    expect(criteria.after).not.toContain('(vi)');
    expect(stays).toMatchObject({ before: 'None recorded', after: '2004 – 2006' });
  });

  it("writes a kind's start set, changed and taken off in the History's words (#3133)", () => {
    const on = (year: number, month: number | null = null) => ({ year, month, day: null, span: null, circa: false });
    const start = (old: unknown, next: unknown) => actRows(act('edited', { kindStart: { kind: 'Monuments & memorials', old, new: next } }))[0];
    expect(start(null, on(1966))).toEqual({ fact: 'Start in Monuments & memorials', before: 'since it was built', after: 'since 1966' });
    expect(start(on(1966), on(1966, 6))).toMatchObject({ before: 'since 1966', after: 'since June 1966' });
    expect(start(on(1966), null)).toMatchObject({ after: 'since it was built' });
  });

  it("writes a place's use as its Dates row reads it (#3133)", () => {
    const [use] = actRows(act('edited', { use: { old: null, new: { what: 'mosque', from: { year: 785, month: null, day: null }, until: { year: 1236, month: null, day: null }, ended: true } } }));
    expect(use).toMatchObject({ before: 'none' });
    expect(use.after).toMatch(/^A mosque from 785 until 1236$/);
  });

  it("moves a place by its two coordinates, and keeps the edit's bookkeeping out of the facts", () => {
    const rows = actRows(act('location_edited', {
      location: { old: { lat: 34.006111111111, lon: 36.208611111111 }, new: { lat: 34.006440556697925, lon: 36.2065162893291 } },
      placeId: 14700,
    }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ before: '34.006111111111, 36.208611111111', after: '34.006440556697925, 36.2065162893291' });
    // Which of a serial site's places, as the History has always named it.
    expect(rows[0].fact).toMatch(/^Place #14700 · /);
  });

  it("corrects a work's makers as two lists", () => {
    const [row] = actRows(act('work_edited', { artists: { old: ['Nicolas Cordier', 'Agasias of Ephesus'], new: ['Agasias of Ephesus'] }, treasureId: 2443 }));
    expect(row.after).toBe('Agasias of Ephesus');
    expect(row.before).toContain('Nicolas Cordier');
    expect(row.fact).toMatch(/^Work #2443 · /);
  });

  it("says which of a work's makers an edit marked as held by attribution (ADR-0320)", () => {
    const names = ['Francisco Goya'];
    const [row] = actRows(act('work_edited', { artists: { old: names, new: names, attributed: { old: [], new: names } }, treasureId: 2443 }));
    expect(row).toMatchObject({ before: 'Francisco Goya', after: 'Attributed to Francisco Goya' });
  });

  it("says the source's value taken was over a value the log never recorded", () => {
    const [row] = actRows(act('accepted_source', { fields: [{ field: 'subjects.commemorates', applied: { via: 'memorials-category', subjects: [{ item: 'Q361', label: 'World War I' }] } }] }));
    expect(row).toMatchObject({ before: null, after: 'World War I' });
  });

  it('lays a changed portrait out by the person, before and after (ADR-0316)', () => {
    const stamp = { imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Khariton%20stamp.jpg', chosen: false };
    expect(actRows(act('portrait_changed', { item: 'Q559844', person: 'Yulii Khariton', portrait: { old: stamp, new: { imageUrl: null, chosen: true } } })))
      .toEqual([{ fact: 'Portrait of Yulii Khariton', before: 'Khariton stamp.jpg from Wikidata', after: 'no portrait' }]);
  });

  it('says why the other subject line changed when the act moved a subject off it (#2476)', () => {
    // Republic Monument, Istanbul: Depicts taken with İnönü, so the dedication gave him up.
    const ataturk = { via: 'commemorates', subjects: [{ item: 'Q5152', label: 'Mustafa Kemal Atatürk' }] };
    const inonu = { via: 'depicts', subjects: [{ item: 'Q183297', label: 'İsmet İnönü' }] };
    const reconciled = [{ field: 'subjects.commemorates', written: ataturk }];
    expect(actRows(act('accepted_source', { fields: [{ field: 'subjects.depicts', applied: inonu }], reconciled }))).toEqual([
      { fact: 'Depicts', before: null, after: 'İsmet İnönü' },
      { fact: 'Commemorates', note: 'Now "Mustafa Kemal Atatürk", without the subjects listed under Depicts' },
    ]);
    expect(actRows(act('published', { fields: ['subjects.depicts'], reconciled: [{ field: 'subjects.commemorates', written: null }] }))).toContainEqual(
      { fact: 'Commemorates', note: 'Now names nobody, without the subjects listed under Depicts' },
    );
  });

  it('reads a verdict as the place in or out of its kind, and marks the calls against the rule', () => {
    const putBack = act('admission_overridden', { reason: 'below the surroundings tier’s cut', pinned: true }, 'Places of worship');
    expect(actRows(putBack)).toEqual([
      { fact: 'Places of worship', before: 'Out, by the rule', after: 'In' },
      { fact: null, note: 'Remembered on later runs' },
    ]);
    expect(againstTheRule(putBack)).toBe(true);

    const refused = act('arrival_refused', { reason: 'kept out by a curator', note: null }, 'Bridges & engineering marvels');
    expect(actRows(refused)).toEqual([{ fact: 'Bridges & engineering marvels', before: 'In, by the rule', after: 'Out' }]);
    // An arrival turned away is the gate's routine review, not a dispute with the rule.
    expect(againstTheRule(refused)).toBe(false);
    expect(againstTheRule(act('kept_out', { kind: 'Archaeology' }, 'Archaeology'))).toBe(true);
    expect(actWhy(refused)).toBeNull();
    expect(curatorWords(refused)).toBeNull();

    const confirmed = act('admission_confirmed', { reason: 'no monument or memorial class' }, 'Monuments & memorials');
    expect(actRows(confirmed)[0]).toMatchObject({ before: 'Out, by the rule', after: 'Out' });
    expect(againstTheRule(confirmed)).toBe(false);
    expect(actWhy(confirmed)).toBe('no monument or memorial class');
    expect(curatorWords(confirmed)).toBeNull();
  });

  it('says "Its kind" for a verdict logged before the log named the membership', () => {
    expect(actRows(act('admission_overridden', { reason: 'not an artwork, and typed: guardhouse', note: null }))[0])
      .toEqual({ fact: 'Its kind', before: 'Out, by the rule', after: 'In' });
  });

  it('names where an arrival went when a curator answered that it belongs in another kind', () => {
    const [row] = actRows(act('arrival_refused', { movedTo: { kind: 'Monuments & memorials' } }, 'Public art'));
    expect(row.after).toBe('Out, into Monuments & memorials');
  });

  it("reads the curator's own words apart from the rule's: the reason picked, and what they wrote (#959)", () => {
    const kept = act('kept_out', { kind: 'Archaeology', note: '  Nothing a visitor can see or enter.  ', reason: 'kept out by a curator' });
    expect(curatorWords(kept)).toEqual({ picked: null, written: 'Nothing a visitor can see or enter.' });
    expect(curatorWords({ ...kept, reason_code: 'not-worth-a-visit' })).toEqual({ picked: 'Nothing to see', written: 'Nothing a visitor can see or enter.' });
    // Any act that offers a reason reads it, a closure or a hand edit among them.
    expect(curatorWords({ ...act('closure_changed', { act: 'add' }), reason_code: 'official-notice' }))
      .toEqual({ picked: CURATION_REASON_WORDS['official-notice'], written: null });
    // Put back against the rule: the rule's reason and the curator's are two.
    const putBack = { ...act('admission_overridden', { reason: 'no place-of-worship class' }), reason_code: 'missing-from-rule' as const };
    expect(actWhy(putBack)).toBe('no place-of-worship class');
    expect(curatorWords(putBack)).toEqual({ picked: 'The rule missed it', written: null });
  });

  it('leaves "Other" out beside the text that says it, and keeps it alone', () => {
    expect(curatorWords({ ...act('kept_out', { note: 'A car park now' }), reason_code: 'other' })).toEqual({ picked: null, written: 'A car park now' });
    expect(curatorWords({ ...act('kept_out', { note: ' ' }), reason_code: 'other' })).toEqual({ picked: 'Other', written: null });
  });

  it("does not take the catalogue's reason for a merge as a curator's words", () => {
    expect(curatorWords(act('merged', { reason: 'equal_wikidata_item' }))).toBeNull();
  });

  it('keeps the History sentence for an act with no fact to lay out', () => {
    // A merge keeps its sentence: it names the kinds the merge moved, which no two columns hold.
    const [row] = actRows(act('merged', { foldedId: 1430, foldedName: 'Torre de Hércules', survivorId: 761, survivorName: 'Tower of Hercules' }));
    expect(row.fact).toBeNull();
    expect(row.note).toBeTruthy();
  });

  it("lays a whole's parts out as before and after: a list line moved, a part taken out", () => {
    expect(actRows(act('part_replaced', {
      lineName: 'Rotunda', reference: '456-002', wholeName: 'Paleochristian and Byzantine Monuments of Thessalonika',
      fromName: 'Arch of Galerius and Rotunda', toName: 'Rotunda',
    }))).toEqual([{ fact: 'Rotunda (456-002) in Paleochristian and Byzantine Monuments of Thessalonika', before: 'Arch of Galerius and Rotunda', after: 'Rotunda' }]);
    expect(actRows(act('part_taken_out', { partName: 'Giralda', wholeName: 'Cathedral, Alcázar and Archivo de Indias in Seville', keptOut: false })))
      .toEqual([{ fact: 'Part of Cathedral, Alcázar and Archivo de Indias in Seville', before: 'Giralda', after: 'No' }]);
  });

  it('names a fact with a capital, as a column heads it', () => {
    expect(actRows(act('published', { fields: ['subjects.commemorates'] }))[0].fact).toBe('Commemorates');
  });

  it('publishes a run\'s fields from waiting to shown, and a whole arrival under its kind', () => {
    expect(actRows(act('published', { scope: 'fields', fields: ['subjects.commemorates'] }))[0])
      .toMatchObject({ before: 'Waiting', after: 'Shown to readers' });
    expect(actRows(act('published', { fields: [], parts: [] }, 'Squares & streets'))[0])
      .toEqual({ fact: 'Squares & streets', before: 'Waiting', after: 'Shown to readers' });
  });
  it("shows what taking the source's value did beside the field: a credit dropped", () => {
    const rows = actRows(act('accepted_source', {
      fields: [{ field: 'image_url', applied: 'https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg' }],
      releasedCredit: true,
    }));
    expect(rows.map((r) => r.note)).toEqual(expect.arrayContaining(['Picture credit dropped with it']));
  });

  it('reads a publication of contents alone as what it released, never as the place appearing', () => {
    const rows = actRows(act('published', { scope: 'contents', fields: [], locations: 2, treasures: 0 }, 'World Heritage Sites'));
    expect(rows.find((r) => r.after === 'Shown to readers')).toBeUndefined();
    expect(rows.map((r) => r.note)).toEqual(['2 points now visible']);
  });

  it('keeps the fields a publication left as the curator wrote them, and what it left waiting', () => {
    const notes = actRows(act('published', { fields: ['name'], claimedFieldsSkipped: ['subjects.commemorates'], heldLeftOpen: 1 })).map((r) => r.note);
    expect(notes).toEqual(expect.arrayContaining(['Kept as the curator wrote it', 'Left waiting: 1']));
  });

  it('lays an arrival a run let in, gone at a dated end, out as out, then in under "No longer there" (#2682)', () => {
    expect(actRows(act('published', { catalogue: 'dated-end', endProperty: 'P576', endYear: 2007 }, 'Bridges & engineering marvels'))).toEqual([
      { fact: 'Bridges & engineering marvels', before: 'Out', after: 'In, under “No longer there”' },
      { fact: null, note: 'Gone since 2007, as Wikidata dates it' },
    ]);
  });

  it("lays a run's refusal of a place it had let in out as in, then out, by the rule (#2650)", () => {
    expect(actRows(act('admission_changed', null, 'Archaeology', 5))).toEqual([
      { fact: 'Archaeology', before: 'In, by the rule', after: 'Out, by the rule' },
    ]);
  });

  it('says whether a put-back is remembered on later runs or lasts until the next one', () => {
    expect(actRows(act('admission_overridden', { pinned: true }, 'Places of worship'))[1].note).toBe('Remembered on later runs');
    expect(actRows(act('admission_overridden', { pinned: false }, 'Places of worship'))[1].note).toBe('For now: the next run applies the rule again');
  });

  it('keeps the whole record of an act whose rows lay out only part of it', () => {
    const added = act('kind_added', { kind: 'Monuments & memorials', type: 'monument', fromArrival: { kind: 'Public art', stays: false } }, null, 6);
    expect(actRecord(added)).toMatch(/from its arrival in Public art/i);
    expect(actRecord(act('merged', { foldedId: 1, foldedName: 'A', survivorId: 2, survivorName: 'B' }))).toBeNull();
  });

  it('names the part whose dates on the World Heritage List a curator corrected (#2662)', () => {
    const year = (y: number) => ({ year: y, month: null, day: null, span: null, circa: false });
    const edited = act('edited', { partListing: {
      whole: 'Moravian Church Settlements', part: 'Gracehill',
      old: { joined: year(2015), withSite: true }, new: { joined: year(2024), withSite: false },
    } });
    expect(actRows(edited)).toEqual([{
      fact: 'Gracehill on the World Heritage List', before: 'Joined with the site, in 2015', after: 'Joined in 2024, after the site',
    }]);
  });

  it("keeps what the part writers record, with their ids, on a row or under it", () => {
    // partRecordController's details for a place made a whole by its first part.
    const added = act('part_added', { wholeId: 21160, partId: 21161, recordId: 9001, partName: 'Giralda', wholeName: 'Cathedral of Seville', becameWhole: true, note: null });
    expect(actRows(added)).toContainEqual({ fact: 'Cathedral of Seville', before: 'One place', after: 'A place made of parts' });
    // partLineController's details for a line moved off a place a source still names.
    const moved = act('part_replaced', {
      recordId: 9002, fromId: 1, fromName: 'Arch of Galerius and Rotunda', toId: 2, toName: 'Rotunda', wholeId: 3,
      wholeName: 'Paleochristian and Byzantine Monuments of Thessalonika', lineName: 'Rotunda', reference: '456-002',
      keptOut: true, refusalId: 7, points: 1, note: null,
    });
    expect(actRows(moved).map((r) => r.note)).toContain('Arch of Galerius and Rotunda kept out while a source still names it');
    // keepOutController's details: the row says it all, and More has nothing to add.
    expect(actRecord(act('kept_out', { kind: 'Archaeology', reason: 'kept out by a curator', note: 'Nothing to see' }, 'Archaeology'))).toBeNull();
    expect(actRecord(act('kind_added', { kind: 'Monuments & memorials', type: 'monument', note: null }, null, 6))).toBeNull();
  });

  it("keeps every part of a gated run's proposal turned down, and what the card still holds open", () => {
    // declineHeldController's details, as for the Sacred City of Caral-Supe's website.
    const withFields = actRows(act('declined_held', {
      fields: [{ field: 'metadata.website', declined: 'http://www.caralperu.gob.pe/nueva/principal_ing.html' }],
      parts: [], fromSyncLogId: 426, heldLeftOpen: 2,
    }));
    expect(withFields.map((r) => r.note)).toEqual([
      'Turned down the run’s: http://www.caralperu.gob.pe/nueva/principal_ing.html',
      '2 still waiting on this card',
    ]);
    const partsAlone = act('declined_held', {
      fields: [], parts: [{ name: 'Torre del Oro', field: 'image_url', declined: 'https://commons.wikimedia.org/wiki/Special:FilePath/T.jpg' }],
      fromSyncLogId: 427, heldLeftOpen: 0,
    });
    expect(actRows(partsAlone)).toHaveLength(1);
    expect(actRows(partsAlone)[0].fact).toMatch(/^Torre del Oro · /);
    expect(actRecord(partsAlone)).toBeNull();
  });

  it("lays out a part's fields a publication applied, and says no place appeared", () => {
    // publishController's details for a work's renamed title, the place itself already shown.
    const rows = actRows(act('published', { scope: 'fields', fields: [], claimedFieldsSkipped: [], parts: [{ kind: 'treasures', name: 'The Surrender of Breda', fields: ['name'], claimedFieldsSkipped: [] }], locations: 0, treasures: 0 }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ before: 'Waiting', after: 'Shown to readers' });
    expect(rows[0].fact).toMatch(/^The Surrender of Breda · /);
  });

  it("shows a fallback act's note once, beside the row, not in its sentence too", () => {
    const [row] = actRows(act('contents_refused', { locations: 2, treasureLinks: 0, note: 'Two pins in the sea' }));
    expect(row.note).not.toContain('Two pins in the sea');
  });

  it('says nothing twice: an edit has no record beyond its rows, and a verdict none beyond its reason, note and pin', () => {
    expect(actRecord(act('edited', { name: { old: 'Bulguksa', new: 'Bulguksa Temple' } }))).toBeNull();
    expect(actRecord(act('admission_overridden', { reason: 'not an artwork', note: 'A guardhouse that is the memorial', pinned: true }))).toBeNull();
    const batch = actRecord(act('admission_pin_released', { kind: 'Monuments & memorials', reason: 'no monument class', systemNote: 'released when the batch answer of 14 September 2026 was read', note: null }));
    expect(batch).toContain('released when the batch answer');
    expect(batch).not.toContain('no monument class');
  });

  it('compares two long values whole, never clipped to the same forty characters', () => {
    const before = 'A long description that runs past forty characters and then says one thing';
    const after = 'A long description that runs past forty characters and then says another';
    const [row] = actRows(act('edited', { description: { old: before, new: after } }));
    expect([row.before, row.after]).toEqual([before, after]);
  });

  it('names the region a rejection was about, and reads its reason as the curator\'s words (#958, #959)', () => {
    const rejected = act('rejected', { reason: 'It stands in Vienna' });
    expect(actRows({ ...rejected, region_name: 'Lower Austria' })).toEqual([{ fact: 'Lower Austria', note: '' }]);
    expect(actRows({ ...act('unrejected', null), region_name: 'Lower Austria' })).toEqual([{ fact: 'Lower Austria', note: '' }]);
    expect(curatorWords({ ...rejected, reason_code: 'other' })).toEqual({ picked: null, written: 'It stands in Vienna' });
  });
});
