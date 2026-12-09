/**
 * The countries a source names on its record of a place, as the codes the
 * base layer's divisions carry (#2135, ADR-0225 decision 14): GADM's country
 * code (`GID_0`), which is the ISO 3166-1 alpha-3 code of every country ISO
 * lists and GADM's own `XKO` for Kosovo, which it does not. A run resolves
 * what its source says into these codes at the outside border, and its
 * record's view keeps them (`source_records.reported_countries`); placement
 * joins them to `administrative_divisions.gadm_country` with no registry of
 * countries between. A source's list is its view, never the place's country
 * (ADR-0232 decision 5).
 *
 * - **UNESCO** names its states parties in ISO alpha-2 (`gadmCountriesOfAlpha2`):
 *   Victoria Falls `ZM, ZW` is `ZMB, ZWE`.
 * - **A Wikidata item** names the countries of its `P17` statements at their
 *   best rank, with no end time and not disputed (`P1310`), each by its own
 *   `P298` (`fetchItemCountries`): Trajan's Bridge `ROU, SRB`; Seleucia
 *   Pieria Turkey alone, whose statement is preferred over Syria's; the Hurva
 *   Synagogue Palestine alone, since its Israel statement is marked disputed
 *   by Palestine; the Western Wall none, since its one best statement is
 *   marked disputed.
 * - **A state no country stands for today names nothing**: a code that is no
 *   current ISO 3166-1 code is dropped, so Stutthof's Nazi Germany, the
 *   Soviet Union's `SUN` and Yugoslavia's `YUG` name none.
 */

import { readsSubset } from './subset/reader.js';
import { entitiesOf } from './subset/entities.js';
import { isNoValue, itemsOf, standingStatements, textOf } from './subset/values.js';
import type { CompactStatement } from '../dumps/wikidata/compactEntity.js';
import { chunk, standing, values, type SparqlFn } from './wikidataQueries.js';
import { extractQid, isQid } from './wikidataUtils.js';

const BATCH = 100;

/**
 * ISO 3166-1 as alpha-2 and alpha-3 pairs, the list the Debian iso-codes
 * package (4.20) publishes: what a code is checked against and how UNESCO's
 * alpha-2 is read.
 */
const ISO_3166_1 = `
  ADAND AEARE AFAFG AGATG AIAIA ALALB AMARM AOAGO AQATA ARARG ASASM ATAUT AUAUS AWABW AXALA AZAZE
  BABIH BBBRB BDBGD BEBEL BFBFA BGBGR BHBHR BIBDI BJBEN BLBLM BMBMU BNBRN BOBOL BQBES BRBRA BSBHS
  BTBTN BVBVT BWBWA BYBLR BZBLZ CACAN CCCCK CDCOD CFCAF CGCOG CHCHE CICIV CKCOK CLCHL CMCMR CNCHN
  COCOL CRCRI CUCUB CVCPV CWCUW CXCXR CYCYP CZCZE DEDEU DJDJI DKDNK DMDMA DODOM DZDZA ECECU EEEST
  EGEGY EHESH ERERI ESESP ETETH FIFIN FJFJI FKFLK FMFSM FOFRO FRFRA GAGAB GBGBR GDGRD GEGEO GFGUF
  GGGGY GHGHA GIGIB GLGRL GMGMB GNGIN GPGLP GQGNQ GRGRC GSSGS GTGTM GUGUM GWGNB GYGUY HKHKG HMHMD
  HNHND HRHRV HTHTI HUHUN IDIDN IEIRL ILISR IMIMN ININD IOIOT IQIRQ IRIRN ISISL ITITA JEJEY JMJAM
  JOJOR JPJPN KEKEN KGKGZ KHKHM KIKIR KMCOM KNKNA KPPRK KRKOR KWKWT KYCYM KZKAZ LALAO LBLBN LCLCA
  LILIE LKLKA LRLBR LSLSO LTLTU LULUX LVLVA LYLBY MAMAR MCMCO MDMDA MEMNE MFMAF MGMDG MHMHL MKMKD
  MLMLI MMMMR MNMNG MOMAC MPMNP MQMTQ MRMRT MSMSR MTMLT MUMUS MVMDV MWMWI MXMEX MYMYS MZMOZ NANAM
  NCNCL NENER NFNFK NGNGA NINIC NLNLD NONOR NPNPL NRNRU NUNIU NZNZL OMOMN PAPAN PEPER PFPYF PGPNG
  PHPHL PKPAK PLPOL PMSPM PNPCN PRPRI PSPSE PTPRT PWPLW PYPRY QAQAT REREU ROROU RSSRB RURUS RWRWA
  SASAU SBSLB SCSYC SDSDN SESWE SGSGP SHSHN SISVN SJSJM SKSVK SLSLE SMSMR SNSEN SOSOM SRSUR SSSSD
  STSTP SVSLV SXSXM SYSYR SZSWZ TCTCA TDTCD TFATF TGTGO THTHA TJTJK TKTKL TLTLS TMTKM TNTUN TOTON
  TRTUR TTTTO TVTUV TWTWN TZTZA UAUKR UGUGA UMUMI USUSA UYURY UZUZB VAVAT VCVCT VEVEN VGVGB VIVIR
  VNVNM VUVUT WFWLF WSWSM YEYEM YTMYT ZAZAF ZMZMB ZWZWE`;

/**
 * Kosovo, which ISO 3166-1 does not list: GADM files it as `XKO`, Wikidata's
 * `P298` reads `XKS`, and `XK` is the alpha-2 code the EU and others assign.
 */
const KOSOVO = 'XKO';

const PAIRS: ReadonlyArray<readonly [string, string]> = [
  ...ISO_3166_1.trim().split(/\s+/).map((pair) => [pair.slice(0, 2), pair.slice(2)] as const),
  ['XK', KOSOVO],
];
const GADM_OF_ALPHA2 = new Map(PAIRS);
const GADM_OF_ALPHA3 = new Map<string, string>([...PAIRS.map(([, alpha3]) => [alpha3, alpha3] as const), ['XKS', KOSOVO]]);
const ALPHA2_OF_GADM = new Map(PAIRS.map(([alpha2, gadm]) => [gadm, alpha2] as const));

/** A list of codes as a record keeps it: each once and sorted, or null where it names none. */
function heldList(codes: Iterable<string | undefined>): string[] | null {
  const held = [...new Set([...codes].filter((code): code is string => code !== undefined))].sort();
  return held.length ? held : null;
}

/** The GADM codes of ISO alpha-2 codes, as UNESCO names its states parties; one ISO does not list names none. */
export function gadmCountriesOfAlpha2(codes: readonly string[] | null): string[] | null {
  return heldList((codes ?? []).map((code) => GADM_OF_ALPHA2.get(code.toUpperCase())));
}

/** The GADM codes of alpha-3 codes, as Wikidata's `P298` gives them; one no country holds today names none. */
export function gadmCountriesOfAlpha3(codes: readonly string[]): string[] | null {
  return heldList(codes.map((code) => GADM_OF_ALPHA3.get(code.toUpperCase())));
}

/** The ISO alpha-2 code of a GADM country code, as a coverage survey names a country, or null where ISO lists none. */
export function alpha2OfGadmCountry(code: string): string | null {
  return ALPHA2_OF_GADM.get(code) ?? null;
}

/** Every GADM country code with its ISO alpha-2 code, as JSON, for a statement that compares the two. */
export const ALPHA2_BY_GADM_JSON = JSON.stringify(Object.fromEntries(ALPHA2_OF_GADM));

/**
 * A `P17` statement the item's editors mark as disputed by someone (`P1310`), which names no
 * country. A disputer of no value is none, since WDQS writes it as `wdno:P1310` rather than a
 * `pq:` triple, as `hasEnded` reads an end time.
 */
const disputed = (statement: CompactStatement) => (statement.qualifiers?.P1310 ?? []).some((value) => !isNoValue(value));

/** Each kept item's countries, read off the local subset: an item it does not keep has no entry. */
async function subsetItemCountries(qids: string[]): Promise<Map<string, string[] | null>> {
  const places = await entitiesOf(qids);
  const countriesOf = new Map([...places].map(([qid, { entity }]) => [
    qid, itemsOf(standingStatements(entity.claims.P17).filter((statement) => !disputed(statement))),
  ] as const));
  const codes = await entitiesOf([...new Set([...countriesOf.values()].flat())]);
  const codesOf = (country: string) => standingStatements(codes.get(country)?.entity.claims.P298)
    .map((statement) => textOf(statement.value)).filter((code): code is string => code !== null);
  return new Map([...countriesOf].map(([qid, countries]) => [qid, gadmCountriesOfAlpha3(countries.flatMap(codesOf))] as const));
}

/** Each asked item's countries, from the live query service: an item it answers nothing for names none. */
async function liveItemCountries(sparql: SparqlFn, qids: string[]): Promise<Map<string, string[] | null>> {
  const found = new Map<string, string[]>(qids.map((qid) => [qid, []]));
  for (const batch of chunk(qids, BATCH)) {
    const answer = await sparql(`
      SELECT ?e ?code WHERE {
        VALUES ?e { ${values(batch)} }
        ${standing('?e', 'P17', '?country')}
        FILTER NOT EXISTS { ?st17 pq:P1310 ?disputedBy }
        ${standing('?country', 'P298', '?code')}
      }`, { kind: 'edges', label: `the countries of ${batch.length} places` });
    for (const row of answer) {
      const qid = extractQid(row.e?.value ?? '');
      if (isQid(qid) && row.code?.value) found.get(qid)?.push(row.code.value);
    }
  }
  return new Map([...found].map(([qid, codes]) => [qid, gadmCountriesOfAlpha3(codes)] as const));
}

/**
 * The countries each item names, as GADM codes, read through the run's door:
 * the local subset where the run reads it, the live query service otherwise.
 * An item with no entry is one the door could read nothing of; null is one
 * that names no country.
 */
export async function fetchItemCountries(sparql: SparqlFn, qids: readonly string[]): Promise<Map<string, string[] | null>> {
  const asked = [...new Set(qids)].filter(isQid);
  if (!asked.length) return new Map();
  return readsSubset(sparql) ? subsetItemCountries(asked) : liveItemCountries(sparql, asked);
}
