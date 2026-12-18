/** Current parameter documentation. It explains the register, never substitutes a threshold in a saved decision. */
import type { KindRule } from '../../api/responses/kindRule.js';
import { ARCHAEOLOGY_SURROUNDINGS_REGISTER, ARCHAEOLOGY_WORLD_REGISTER, SURROUNDINGS_REGISTER, WORLD_REGISTER, type Parameter } from '../../services/sync/places/admissionRegister.js';

const REF = String.raw`(?:#\d+|ADR-\d+(?: decisions? \d+(?:(?:, | and )\d+)*)?)`;

/**
 * A register's derivation as a curator reads it: a screen names no issue or ADR
 * (docs/tech/interface-writing.md), so the numbers it cites for whoever maintains
 * the rule go and every figure and clause stays. The register writes a citation
 * as a parenthesis of its own or at the head of one, and the spec holds every
 * entry to that. "a lock (#2177: 370 places out) and a bridge (#2324) enter"
 * reads "a lock (370 places out) and a bridge enter".
 */
function screenDerivation(text: string): string {
  return text
    .replace(new RegExp(String.raw`\s*\(${REF}(?:,\s*${REF})*\)`, 'g'), '')
    .replace(new RegExp(String.raw`\(${REF}(?:,\s*${REF})*:\s*`, 'g'), '(')
    .replace(new RegExp(String.raw`(?:,|;)\s*${REF}(?=[,)])`, 'g'), '');
}

type Reference = NonNullable<KindRule['reference']>;
const W = WORLD_REGISTER;
const S = SURROUNDINGS_REGISTER;
const SHARES = new Set(['world.editions', 'world.readers', 'world.guided', 'world.stay', 'nearby.editions', 'nearby.readers', 'nearby.guides', 'nearby.venues', 'nearby.stayReaders', 'nearby.stayEditions']);
const entry = (key: string, label: string, parameter: Parameter<unknown>): Reference[number] => {
  const share = SHARES.has(key);
  let value = String(parameter.value);
  if (Array.isArray(parameter.value)) value = parameter.value.join(', ');
  if (typeof parameter.value === 'boolean') value = parameter.value ? 'Yes' : 'No';
  if (typeof parameter.value === 'number') {
    const scale = share ? 100 : 1;
    value = (parameter.value * scale).toLocaleString('en-US');
    if (share) value += '%';
  }
  return { key, label, value, derivation: screenDerivation(parameter.derivation), evidence: parameter.evidence, date: parameter.date };
};

/** Only parameters relevant to the measurements actually offered by this response. */
export function admissionReference(world: boolean, nearby: boolean, venues: boolean, kind: { archaeology?: boolean; bridges?: boolean } = {}): Reference {
  return [
    ...(world ? [
      entry('world.editions', 'World language percentile', W.editionsQuantile),
      entry('world.readers', 'World readership percentile', W.readersQuantile),
      entry('world.guided', 'Readership percentile with a guide or list', W.guidedQuantile),
      entry('world.guideMinimum', 'Minimum Wikivoyage editions for a guide mark', W.guideEditions),
      entry('world.stay', 'Retention share of the world thresholds', W.stayShare),
    ] : []),
    ...(nearby ? [
      entry('nearby.radius', 'Neighbourhood radius, km', S.radiusKm),
      entry('nearby.density', 'Density measured at the nearest place of rank', S.densityNeighbours),
      entry('nearby.ratio', 'Largest density ratio between neighbours', S.densityRatio),
      entry('nearby.best', 'Best places setting the median', S.best),
      entry('nearby.editionsMinimum', 'Minimum Wikipedia languages', S.minLanguages),
      entry('nearby.readersMinimum', 'Rank setting the yearly readership minimum', { ...S.minReaders, value: S.minReaders.value.rank }),
      entry('nearby.editions', 'Share of the language median', S.editionsShare),
      entry('nearby.readers', 'Share of the readership median', S.readersShare),
      entry('nearby.guides', 'Share of the guide median', S.guideShare),
      entry('nearby.editionsGroup', 'Neighbours from which the language comparison reads its plain share', S.editionsGroupFloor),
      entry('nearby.readersGroup', 'Neighbours from which the readership comparison reads its plain share', S.readersGroupFloor),
      entry('nearby.smallGroup', 'Fewest neighbours for the language and readership comparisons', S.thinGroupMinimum),
      entry('nearby.smallGroupRise', 'Power of the rise among fewer neighbours', S.thinGroupExponent),
      entry('nearby.guidesGroup', 'Neighbours needed for the guide comparison', S.guideGroupFloor),
      entry('nearby.stayReaders', 'Readership retention share', S.stayReadersShare),
      entry('nearby.stayEditions', 'Language retention share', S.stayEditionsShare),
    ] : []),
    ...(nearby && kind.archaeology ? [
      entry('kind.mapped', 'Map evidence required for an archaeology site', ARCHAEOLOGY_SURROUNDINGS_REGISTER.mapped),
      entry('kind.namedRuin', 'Distance to a named ruin, m', ARCHAEOLOGY_SURROUNDINGS_REGISTER.namedRuinWithinMetres),
      entry('kind.heritageMap', 'World Heritage listing can stand for map evidence', ARCHAEOLOGY_SURROUNDINGS_REGISTER.listedStandsForTheMap),
    ] : []),
    ...(world && kind.archaeology ? [
      entry('kind.heritageWorld', 'World Heritage listing can supply a world guide mark', ARCHAEOLOGY_WORLD_REGISTER.listedIsAMark),
    ] : []),
    ...(nearby && kind.bridges ? [
      entry('kind.guideTypes', 'Types that also require a guide', S.guideForTypes),
      entry('kind.heritageTypes', 'Types whose heritage designation can stand for a guide', S.heritageForTypes),
    ] : []),
    ...(venues ? [
      entry('nearby.venues', 'Share of the cafés and restaurants median', S.venueShare),
      entry('nearby.venuesRadius', 'Radius for cafés and restaurants, m', S.venueRadiusM),
      entry('nearby.venuesLine', 'Distance from a street to its venues, m', S.venueLineM),
      entry('nearby.venuesMinLine', 'Shortest street measured along its line, m', S.venueLineMinM),
      entry('nearby.venuesGroup', 'Neighbours needed for the venue comparison', S.venueGroupFloor),
    ] : []),
  ];
}
