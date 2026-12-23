/**
 * The dated facts of a place a curator corrects through one endpoint and one
 * form (#3353, ADR-0302), each with the reasons each act offers. The endpoint
 * refuses a body by this table and the form is drawn from it, so neither
 * offers what the other refuses. A fact is named as the periods it is held in
 * (`PERIOD_SAYS`, `lifetime.ts`), and every reason is one of
 * `CURATION_REASON_CODES` (`curationLog.ts`).
 */

/** What a curator does to a fact's list of periods. */
export type DatedFactAct = 'add' | 'change' | 'remove';

export const DATED_FACTS = {
  /**
   * When it stood in ruins (#3135, ADR-0267): the Kaiser-Wilhelm-Gedächtniskirche
   * since its bombing on 22 November 1943, the Church of Our Lady in Dresden
   * until it was rebuilt by 2005. Taken off where the place was never one.
   */
  ruined: {
    reasons: {
      add: ['place-history', 'official-notice', 'other'],
      change: ['place-history', 'official-notice', 'rebuilt', 'other'],
      remove: ['never-ruined', 'other'],
    },
  },
  /**
   * When a place of worship was not in worship (#3254, ADR-0274): the Old
   * Synagogue in Kraków, a museum since 1958, as its own website says. Taken
   * off where services are held there.
   */
  secular: {
    reasons: {
      add: ['place-history', 'own-website', 'official-notice', 'other'],
      change: ['place-history', 'own-website', 'official-notice', 'other'],
      remove: ['services-held', 'other'],
    },
  },
} as const satisfies Record<string, { reasons: Record<DatedFactAct, readonly string[]> }>;

export type DatedFact = keyof typeof DATED_FACTS;

/** A reason some act on a dated fact offers. */
export type DatedFactReason = (typeof DATED_FACTS)[DatedFact]['reasons'][DatedFactAct][number];

/** The reasons one act on one fact offers. */
export const datedFactReasons = (fact: DatedFact, act: DatedFactAct): readonly DatedFactReason[] => DATED_FACTS[fact].reasons[act];
