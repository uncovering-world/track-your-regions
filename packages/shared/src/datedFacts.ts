/**
 * The dated facts of a place a curator corrects through one endpoint and one
 * form (#3353, ADR-0302), each with which days its period takes, what it holds
 * besides them and the reasons each act offers. The endpoint refuses a body by
 * this table and the form is drawn from it, so neither offers what the other
 * refuses. A fact of the place is named as the periods it is held in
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
    days: 'span',
    ofKind: false,
    named: false,
    endsUnknown: false,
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
    days: 'span',
    ofKind: false,
    named: false,
    endsUnknown: false,
    reasons: {
      add: ['place-history', 'own-website', 'official-notice', 'other'],
      change: ['place-history', 'own-website', 'official-notice', 'other'],
      remove: ['services-held', 'other'],
    },
  },
  /**
   * What it was used as (#3133, ADR-0217 decision 2): the Mosque-Cathedral of
   * Córdoba a mosque until 1236. Each period names its use, a type of a kind
   * the place is in, and may have ended on a day nobody knows.
   */
  used: {
    days: 'span',
    ofKind: false,
    named: true,
    endsUnknown: true,
    reasons: {
      add: ['place-history', 'own-website', 'official-notice', 'other'],
      change: ['place-history', 'own-website', 'official-notice', 'other'],
      remove: ['place-history', 'own-website', 'official-notice', 'other'],
    },
  },
  /**
   * When the institution it is was founded (#3174): the Gemäldegalerie in 1830.
   * Taken off a place read as an institution that is not one.
   */
  founded: {
    days: 'start',
    ofKind: false,
    named: false,
    endsUnknown: false,
    reasons: {
      add: ['source-page', 'place-history', 'official-notice', 'other'],
      change: ['source-page', 'place-history', 'official-notice', 'other'],
      remove: ['source-page', 'place-history', 'official-notice', 'other'],
    },
  },
  /**
   * When it became what a kind offers it as (#3133, ADR-0273): the Genbaku
   * Dome, built in 1915, a memorial since 1966. Taken off where it was that
   * since it was built.
   */
  began: {
    days: 'start',
    ofKind: true,
    named: false,
    endsUnknown: false,
    reasons: {
      add: ['place-history', 'own-website', 'official-notice', 'other'],
      change: ['place-history', 'own-website', 'official-notice', 'other'],
      remove: ['place-history', 'source-page', 'other'],
    },
  },
} as const satisfies Record<string, {
  /** Which days its period takes: from one until another, or its start alone, and then the list holds one at most. */
  days: 'span' | 'start';
  /** Whether it is a fact of one kind the place is in, which an act names, and not of the place. */
  ofKind: boolean;
  /** Whether a period names what it was (`what`). */
  named: boolean;
  /** Whether a period may have ended on a day not known. */
  endsUnknown: boolean;
  reasons: Record<DatedFactAct, readonly string[]>;
}>;

export type DatedFact = keyof typeof DATED_FACTS;

/** A reason some act on a dated fact offers. */
export type DatedFactReason = (typeof DATED_FACTS)[DatedFact]['reasons'][DatedFactAct][number];

/** The reasons one act on one fact offers. */
export const datedFactReasons = (fact: DatedFact, act: DatedFactAct): readonly DatedFactReason[] => DATED_FACTS[fact].reasons[act];
