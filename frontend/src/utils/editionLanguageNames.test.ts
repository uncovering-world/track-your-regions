import { describe, expect, it } from 'vitest';
import { editionLanguageName, NAMED_EDITIONS } from './editionLanguageNames';

/**
 * Every Wikipedia edition dev's `wikipedia_editions` held on 2 Dec 2026, by its
 * subdomain: 337 of its 338 sites. The one left out is `abstractwiki`, Abstract
 * Wikipedia, which is no language.
 */
const DEV_EDITIONS = (
  'ab ace ady af als am an ang ann anp ar arc ary arz as ast atj av avk awa ay az azb ba ban bar ' +
  'bat-smg bbc bcl bdr be be-tarask bew bg bh bi bjn blk bm bn bo bpy br bs btm bug bxr ca cbk-zam ' +
  'cdo ce ceb chr ckb co crh cs csb cu cv cy da dag de dga diq dsb dtp dty dv dz ee el eml en eo es ' +
  'et eu ext fa fat ff fi fiu-vro fj fo fon fr frp frr fur fy ga gag gan gcr gd gl glk gn gom gor ' +
  'got gpe gu guc gur guw gv ha hak haw he hi hif hr hsb ht hu hy hyw ia iba id ie ig igl ik ilo ' +
  'inh io is isv it iu ja jam jbo jv ka kaa kab kai kaj kbd kbp kcg kg kge ki kk km kn knc ko koi ' +
  'krc ks ksh ku kus kv kw ky la lad lb lbe lez lfn lg li lij lld lmo ln lo lt ltg lv mad mag mai ' +
  'map-bms mdf mg mhr mi min mk ml mn mni mnw mos mr mrj ms mt mwl my myv mzn nah nap nds nds-nl ne ' +
  'new nia nl nn no nov nqo nr nrm nso nup nv ny oc olo om or os pa pag pam pap pcd pcm pdc pfl pi ' +
  'pl pms pnb pnt ppl ps pt pwn qu rki rm rmy rn ro roa-rup roa-tara rsk ru rue rw sa sah sat sc ' +
  'scn sco sd se sh shi shn si simple sk skr sl sm smn sn so sq sr srn ss st stq su sv sw syl szl ' +
  'szy ta tcy tdd te tet tg th ti tk tl tly tn to tok tr ts tt tum tw ty tyv udm ug uk ur uz ve vec ' +
  'vep vi vls vo wa war wo wuu xal xh xmf yi yo za zea zgh zh zh-classical zh-min-nan zh-yue zu ').trim().split(' ');

describe("an edition's language in its own words", () => {
  it('names the languages the browser misnames as their readers do (Cathedral Square, Moscow)', () => {
    expect(editionLanguageName('arz')).toBe('مصرى');
    expect(editionLanguageName('be')).toBe('Беларуская');
    expect(editionLanguageName('mk')).toBe('Македонски');
    expect(editionLanguageName('ru')).toBe('Русский');
    expect(editionLanguageName('cs')).toBe('Čeština');
    expect(editionLanguageName('de')).toBe('Deutsch');
    expect(editionLanguageName('zh-classical')).toBe('文言');
  });

  it('holds a name for every edition the catalogue holds', () => {
    expect(DEV_EDITIONS).toHaveLength(337);
    expect(DEV_EDITIONS.filter((code) => !NAMED_EDITIONS.has(code))).toEqual([]);
  });

  it('falls back to what the browser knows, then to the code', () => {
    expect(editionLanguageName('not a code')).toBe('not a code');
  });
});
