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
    opens: false,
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
    opens: false,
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
    opens: false,
    endsUnknown: true,
    reasons: {
      add: ['place-history', 'own-website', 'official-notice', 'other'],
      change: ['place-history', 'own-website', 'official-notice', 'other'],
      remove: ['place-history', 'own-website', 'official-notice', 'other'],
    },
  },
  /**
   * When the institution it is was founded (#3174): the Gemäldegalerie in 1830.
   * Galleria Borghese's 1902 is an opening, which a curator says or unsays
   * (#3355). Taken off a place read as an institution that is not one.
   */
  founded: {
    days: 'start',
    ofKind: false,
    named: false,
    opens: true,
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
    opens: false,
    endsUnknown: false,
    reasons: {
      add: ['place-history', 'own-website', 'official-notice', 'other'],
      change: ['place-history', 'own-website', 'official-notice', 'other'],
      remove: ['place-history', 'source-page', 'other'],
    },
  },
  /**
   * When a World Heritage Site stood on the List of World Heritage in Danger
   * (#2648): Cologne Cathedral from July 2004 until July 2006, Aleppo since
   * 2013. A stay may have ended on a day nobody states. Taken off where the
   * List's own page says the site was not on it.
   */
  endangered: {
    days: 'span',
    ofKind: true,
    named: false,
    opens: false,
    endsUnknown: true,
    reasons: {
      add: ['source-page', 'source-text', 'other'],
      change: ['source-page', 'source-text', 'other'],
      remove: ['source-page', 'source-text', 'other'],
    },
  },
  /**
   * Whether it stands, and until when it stood (#2649, ADR-0217 decision 5):
   * Nelson's Pillar until 8 March 1966, destroyed. The place's, or a kind's:
   * the Rodin Gallery closed as a museum in 2016, and its building stands
   * (#3093). It is ended, told another end, or said to stand again; and the
   * place's own start is said to be a building's or an opening (#3355).
   */
  stood: {
    days: 'end',
    ofKind: 'either',
    named: false,
    opens: true,
    endsUnknown: true,
    reasons: {
      end: ['missing-from-rule', 'other'],
      change: ['source-page', 'place-history', 'official-notice', 'other'],
      reopen: ['never-gone', 'rebuilt', 'other'],
    },
  },
} as const satisfies Record<string, {
  /**
   * Which days its period takes: from one until another; its start alone, and
   * then the list holds one at most; or its end alone, and then an act is a
   * change of the list's last period, which keeps its start and may say how it ended.
   */
  days: 'span' | 'start' | 'end';
  /** Whether it is a fact of one kind the place is in, which an act names, of the place, or of either. */
  ofKind: boolean | 'either';
  /** Whether a period names what it was (`what`). */
  named: boolean;
  /**
   * Whether an act says if the start is an opening (`opening`, #3355), which words it: an institution was founded or
   * opened, a building built or opened. Never in a kind, where a place always opens.
   */
  opens: boolean;
  /** Whether a period may have ended on a day not known. */
  endsUnknown: boolean;
  /** By act, one that is not here not being taken; a change that ends an open period (`end`) or opens an ended one (`reopen`) may ask its own. */
  reasons: Partial<Record<DatedFactAct | 'end' | 'reopen', readonly string[]>>;
}>;

export type DatedFact = keyof typeof DATED_FACTS;

type ReasonsOf<Reasons> = Reasons[keyof Reasons];
/** A reason some act on a dated fact offers. */
export type DatedFactReason = Extract<{ [F in DatedFact]: ReasonsOf<(typeof DATED_FACTS)[F]['reasons']> }[DatedFact], readonly string[]>[number];

/** The reasons one act on one fact offers, a change by whether the period had ended (`was`) and has (`now`); none where the fact takes no such act. */
export function datedFactReasons(fact: DatedFact, act: DatedFactAct, was = false, now = was): readonly DatedFactReason[] {
  const reasons: Partial<Record<DatedFactAct | 'end' | 'reopen', readonly DatedFactReason[]>> = DATED_FACTS[fact].reasons;
  const turned = was ? reasons.reopen : reasons.end;
  return (act === 'change' && was !== now ? turned : undefined) ?? reasons[act] ?? [];
}
