import { describe, expect, it } from 'vitest';
import { dotLabel, dotWords, wordsOfPart } from './dotWords';

const point = (name: string | null, external_ref: string | null = null) => ({
  id: 22878, experience_id: 22069, name, external_ref, latitude: 55.75889, longitude: 37.58056,
});

describe('what a dot is called', () => {
  it('is the building it stands on, and then the group it is of', () => {
    expect(dotWords({ name: 'Seven Sisters' }, point('Kudrinskaya Square Building'), 7))
      .toEqual({ title: 'Kudrinskaya Square Building', under: 'Part of Seven Sisters', isPart: true });
  });

  it('keeps the reference of a World Heritage component, which tells four belfries of one name apart', () => {
    expect(dotWords({ name: 'Belfries of Belgium and France' }, point('Stadhuis met Belfort', '943-012'), 56).under)
      .toBe('Part of Belfries of Belgium and France (943-012)');
  });

  it('leads with the whole where a part has no name of its own, and tells it apart underneath', () => {
    const viaAppia = { name: 'Via Appia. Regina Viarum' };
    expect(dotWords(viaAppia, point(null, '1708-003'), 22)).toEqual({ title: viaAppia.name, under: '1708-003', isPart: false });
    expect(dotWords(viaAppia, point(viaAppia.name, '1708-003'), 22).under).toBe('1708-003');
    expect(dotWords(viaAppia, point(viaAppia.name), 22).under).toBe('55.75889, 37.58056');
    expect(dotWords(viaAppia, point(null), 22).under).toBe('55.75889, 37.58056');
  });

  it('is the work for each of its casts, and the city underneath', () => {
    expect(dotWords({ name: 'Maman', cast_group: true }, point('Bilbao'), 4)).toEqual({ title: 'Maman', under: 'Bilbao', isPart: false });
  });

  it('is the object alone for its own pin', () => {
    expect(dotWords({ name: 'Louvre' }, null, 1)).toEqual({ title: 'Louvre', under: null, isPart: false });
    expect(wordsOfPart({ name: 'Louvre', isCastGroup: false }, 'Louvre', null).under).toBeNull();
  });

  it('is written as text, never as markup', () => {
    const label = dotLabel({ title: '<em>Stato da Terra</em>', under: 'Part of <img src=x>' });
    expect(label.textContent).toBe('<em>Stato da Terra</em>Part of <img src=x>');
    expect(label.querySelector('em, img')).toBeNull();
  });
});
